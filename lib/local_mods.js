var armaClassParser = require('arma-class-parser')
var async = require('async')
var events = require('events')
var fs = require('fs')
var glob = require('glob')
var path = require('path')

function stripBOM (data) {
  return data.charCodeAt(0) === 0xFEFF ? data.slice(1) : data
}

function toPosix (file) {
  return file.split(path.sep).join('/')
}

// Reads mod.cpp or meta.cpp of a mod, null if missing or invalid
function readCpp (file, cb) {
  fs.readFile(file, 'utf8', function (err, data) {
    if (err) {
      return cb(null, null)
    }

    try {
      cb(null, armaClassParser.parse(stripBOM(data)))
    } catch (err) {
      console.log('Error parsing ' + file + ', ' + err)
      cb(null, null)
    }
  })
}

// Folder of the game, absolute or relative to the game folder
function resolveFolder (config, folder) {
  return path.resolve(config.path || '', folder)
}

// Path used for -mod, relative to the game folder when the mod is inside it, otherwise absolute
function launchPath (config, modPath) {
  if (config.path) {
    var relative = path.relative(path.resolve(config.path), modPath)
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
      return relative
    }
  }

  return modPath
}

// @mod folders below one folder, e.g. the game folder, a dev folder or an ArmA3Sync repository
// options.root: folder to list, absolute
// options.source: 'local' or 'a3sync'
// options.repository: ArmA3Sync repository name
// options.legacyRoot: modsPath folder, mods listed before ids were launch paths used ids relative to it
// options.ignore: other mod folders inside root, listed by their own LocalMods
var LocalMods = function (config, options) {
  this.config = config
  this.options = Object.assign({ source: 'local' }, options)
  this.mods = []
}

LocalMods.prototype = Object.create(events.EventEmitter.prototype)

LocalMods.resolveFolder = resolveFolder

LocalMods.prototype.find = function (id) {
  return this.mods.find(function (mod) {
    return mod.id === id
  })
}

LocalMods.prototype.ignorePatterns = function () {
  var root = this.options.root
  return (this.options.ignore || []).map(function (folder) {
    return toPosix(path.relative(root, folder)) + '/**'
  })
}

LocalMods.prototype.createMod = function (modPath, cpp) {
  var options = this.options
  var id = toPosix(launchPath(this.config, modPath))
  var mod = {
    addonName: path.basename(modPath),
    downloading: false,
    id: id,
    launchPath: launchPath(this.config, modPath),
    local: true,
    name: (cpp.modCpp && cpp.modCpp.name) || path.basename(modPath),
    needsUpdate: false,
    path: modPath,
    source: options.source,
    workshopId: cpp.metaCpp && cpp.metaCpp.publishedid ? String(cpp.metaCpp.publishedid) : undefined
  }

  if (options.repository) {
    mod.repository = options.repository
  }

  if (options.legacyRoot) {
    var legacyId = toPosix(path.relative(options.legacyRoot, modPath))
    if (legacyId !== id) {
      mod.legacyId = legacyId
    }
  }

  return mod
}

// Lists mods and emits them, calls back when done
LocalMods.prototype.updateMods = function (cb) {
  var self = this
  var root = this.options.root

  function done (mods) {
    self.mods = mods.sort(function (a, b) {
      return a.name.localeCompare(b.name)
    })
    self.emit('mods', self.mods)
    if (cb) {
      cb(null, self.mods)
    }
  }

  if (!root) {
    return done([])
  }

  glob('**/@*/addons', { cwd: root, ignore: this.ignorePatterns() }, function (err, files) {
    if (err) {
      console.log('Error listing mods in ' + root + ', ' + err)
      files = []
    }

    async.map(files, function (file, cb) {
      // Mod folder of its addons folder
      var modPath = path.join(root, path.dirname(file))

      async.parallel({
        modCpp: readCpp.bind(null, path.join(modPath, 'mod.cpp')),
        metaCpp: readCpp.bind(null, path.join(modPath, 'meta.cpp'))
      }, function (err, cpp) {
        cb(err, self.createMod(modPath, cpp))
      })
    }, function (err, mods) {
      if (err) {
        console.log('Error reading mods in ' + root + ', ' + err)
        mods = []
      }

      done(mods)
    })
  })
}

// Deletes a listed mod
LocalMods.prototype.delete = function (id, cb) {
  var self = this
  var mod = this.find(id)

  if (!mod) {
    var err = new Error('Invalid mod: ' + id)
    err.invalid = true
    return cb(err)
  }

  fs.rm(mod.path, { recursive: true, force: true }, function (err) {
    if (!err) {
      self.updateMods()
    }

    cb(err || null)
  })
}

function isInside (folder, parent) {
  var relative = path.relative(parent, folder)
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative)
}

// Folders with @mods: ArmA3Sync repositories, modsPath or the game folder, then localMods.
// The first source of a folder wins, folders inside others are listed by their own source.
// id and label identify the folder when uploading mods.
LocalMods.sources = function (config) {
  var sources = []

  function add (folder, options) {
    if (!folder && folder !== '') {
      return
    }

    var root = resolveFolder(config, folder)
    var exists = sources.some(function (source) {
      return source.root === root
    })
    if (!exists) {
      sources.push(Object.assign({ id: String(sources.length), root: root }, options))
    }
  }

  ;(config.a3sync || []).forEach(function (repository) {
    add(repository.path, { label: 'A3Sync ' + repository.name, source: 'a3sync', repository: repository.name })
  })

  if (config.path) {
    add(config.modsPath || '', {
      label: config.modsPath || 'Game folder',
      legacyRoot: config.modsPath ? resolveFolder(config, config.modsPath) : undefined,
      source: 'local'
    })
  }

  ;(config.localMods || []).forEach(function (folder) {
    add(folder, { label: folder, source: 'local' })
  })

  sources.forEach(function (source) {
    source.ignore = sources.filter(function (other) {
      return isInside(other.root, source.root)
    }).map(function (other) {
      return other.root
    })
  })

  return sources
}

module.exports = LocalMods
