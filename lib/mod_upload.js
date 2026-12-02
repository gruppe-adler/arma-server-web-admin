var crypto = require('crypto')
var fs = require('fs')
var path = require('path')
var stream = require('stream')
var yauzl = require('yauzl')

// Staged uploads are hidden folders in the mod folder, renaming from there is atomic.
// Mod listing skips them, glob does not match dot folders. ArmA3Sync and arma3sync-lib skip names
// containing .a3s, so a repository built while an upload waits for confirmation does not publish it.
var STAGING_PREFIX = '.a3s-admin-upload-'
var OLD_PREFIX = '.a3s-admin-old-'

// Uploads replacing existing mods wait this long for the confirmation
var PENDING_TIMEOUT = 15 * 60 * 1000

function invalid (message) {
  var err = new Error(message)
  err.invalid = true
  return err
}

function randomId () {
  return crypto.randomBytes(8).toString('hex')
}

// Relative path of an uploaded file or zip entry, null if it could leave the upload folder
function safeRelativePath (name) {
  var segments = String(name || '').replace(/\\/g, '/').split('/').filter(function (segment) {
    return segment !== '' && segment !== '.'
  })

  if (!segments.length || /^[a-zA-Z]:/.test(segments[0]) || /^[/\\]/.test(name) || segments.some(function (segment) {
    return segment === '..'
  })) {
    return null
  }

  return segments.join(path.sep)
}

// Files of macOS zips and Finder, not part of the mod
function isJunk (relativePath) {
  return relativePath.split(path.sep).some(function (segment) {
    return segment === '__MACOSX' || segment === '.DS_Store'
  })
}

function extractZip (zipPath, folder, cb) {
  yauzl.open(zipPath, { lazyEntries: true }, function (err, zip) {
    if (err) {
      return cb(invalid('Invalid zip file: ' + err.message))
    }

    var finished = false
    function done (err) {
      if (!finished) {
        finished = true
        zip.close()
        cb(err || null)
      }
    }

    zip.on('error', function (err) {
      done(invalid('Invalid zip file: ' + err.message))
    })
    zip.on('end', function () {
      done()
    })
    zip.on('entry', function (entry) {
      var relativePath = safeRelativePath(entry.fileName)
      if (!relativePath) {
        return done(invalid('Invalid path in zip file: ' + entry.fileName))
      }

      var target = path.join(folder, relativePath)
      if (isJunk(relativePath)) {
        return zip.readEntry()
      }

      if (/\/$/.test(entry.fileName)) {
        return fs.promises.mkdir(target, { recursive: true }).then(function () {
          zip.readEntry()
        }, done)
      }

      fs.promises.mkdir(path.dirname(target), { recursive: true }).then(function () {
        zip.openReadStream(entry, function (err, readStream) {
          if (err) {
            return done(err)
          }

          stream.pipeline(readStream, fs.createWriteStream(target), function (err) {
            if (err) {
              return done(err)
            }
            zip.readEntry()
          })
        })
      }, done)
    })

    zip.readEntry()
  })
}

// Files of a folder picked in the browser, their names are paths relative to the picked folder's parent
function copyFiles (files, folder) {
  return files.reduce(function (previous, file) {
    return previous.then(function () {
      var relativePath = safeRelativePath(file.originalname)
      if (!relativePath) {
        throw invalid('Invalid file path: ' + file.originalname)
      }

      if (isJunk(relativePath)) {
        return
      }

      var target = path.join(folder, relativePath)
      return fs.promises.mkdir(path.dirname(target), { recursive: true }).then(function () {
        // Uploads are stored in the temp folder, which can be another disk
        return fs.promises.copyFile(file.path, target)
      })
    })
  }, Promise.resolve())
}

function isDirectory (file) {
  return fs.promises.stat(file).then(function (stat) {
    return stat.isDirectory()
  }, function () {
    return false
  })
}

function hasAddons (folder) {
  return fs.promises.readdir(folder, { withFileTypes: true }).then(function (entries) {
    return entries.some(function (entry) {
      return entry.isDirectory() && entry.name.toLowerCase() === 'addons'
    })
  })
}

// Mod folders are listed with an @ prefix
function modName (name) {
  return name.startsWith('@') ? name : '@' + name
}

// Moves the mods of an upload to the top of the staging folder and returns their folder names.
// Uploads are either mod folders (@mod/addons), a single mod without its folder (addons/) named
// after the upload, or one wrapper folder around those, e.g. release/@mod/addons.
function findMods (staging, uploadName) {
  return hasAddons(staging).then(function (isMod) {
    if (isMod) {
      var name = modName(uploadName)
      var temp = staging + '-mod'
      return fs.promises.rename(staging, temp).then(function () {
        return fs.promises.mkdir(staging)
      }).then(function () {
        return fs.promises.rename(temp, path.join(staging, name))
      }).then(function () {
        return [name]
      })
    }

    return fs.promises.readdir(staging, { withFileTypes: true }).then(function (entries) {
      var folders = entries.filter(function (entry) {
        return entry.isDirectory()
      }).map(function (entry) {
        return entry.name
      })

      return Promise.all(folders.map(function (folder) {
        return hasAddons(path.join(staging, folder))
      })).then(function (modFlags) {
        var mods = folders.filter(function (folder, index) {
          return modFlags[index]
        })

        if (mods.length) {
          return Promise.all(mods.map(function (folder) {
            var name = modName(folder)
            if (name === folder) {
              return folder
            }

            return fs.promises.rename(path.join(staging, folder), path.join(staging, name)).then(function () {
              return name
            })
          }))
        }

        // One wrapper folder around the mods
        if (folders.length === 1 && entries.length === 1) {
          var wrapper = path.join(staging, folders[0])
          var unwrapped = staging + '-unwrapped'
          return fs.promises.rename(wrapper, unwrapped).then(function () {
            return fs.promises.rm(staging, { recursive: true, force: true })
          }).then(function () {
            return fs.promises.rename(unwrapped, staging)
          }).then(function () {
            return findMods(staging, folders[0])
          })
        }

        throw invalid('No mod found, a mod is a folder with an addons folder')
      })
    })
  })
}

// Uploads of local mods into one of the mod folders
function ModUploads (mods) {
  this.mods = mods
  this.pending = {}
}

ModUploads.STAGING_PREFIX = STAGING_PREFIX

ModUploads.prototype.findSource = function (folderId) {
  return this.mods.local.find(function (source) {
    return source.options.id === String(folderId)
  })
}

// Calls back with { id, folder, mods, conflicts, repository }. Without conflicts the mods are installed,
// otherwise the upload waits for confirm(id) or cancel(id).
ModUploads.prototype.upload = function (folderId, files, cb) {
  var self = this
  var source = this.findSource(folderId)
  var staging = null

  function removeTempFiles () {
    return Promise.all(files.map(function (file) {
      return fs.promises.rm(file.path, { force: true })
    }))
  }

  Promise.resolve().then(function () {
    if (!source) {
      throw invalid('Unknown mod folder: ' + folderId)
    }

    if (!files.length) {
      throw invalid('No files uploaded')
    }

    return isDirectory(source.options.root)
  }).then(function (exists) {
    if (!exists) {
      throw invalid('Mod folder ' + source.options.label + ' does not exist')
    }

    staging = path.join(source.options.root, STAGING_PREFIX + randomId())
    return fs.promises.mkdir(staging)
  }).then(function () {
    var zip = files.length === 1 && path.extname(files[0].originalname).toLowerCase() === '.zip'
    var uploadName = zip ? path.basename(files[0].originalname, path.extname(files[0].originalname)) : 'mod'
    var extracted = copyFiles
    if (zip) {
      extracted = function () {
        return new Promise(function (resolve, reject) {
          extractZip(files[0].path, staging, function (err) {
            return err ? reject(err) : resolve()
          })
        })
      }
    }

    return extracted(files, staging).then(function () {
      return findMods(staging, safeRelativePath(uploadName) ? path.basename(uploadName) : 'mod')
    })
  }).then(function (names) {
    return Promise.all(names.map(function (name) {
      return isDirectory(path.join(source.options.root, name))
    })).then(function (existing) {
      var upload = {
        conflicts: names.filter(function (name, index) {
          return existing[index]
        }),
        folder: source.options.label,
        id: randomId(),
        mods: names,
        repository: source.options.repository || null
      }

      if (upload.conflicts.length) {
        self.pending[upload.id] = {
          names: names,
          source: source,
          staging: staging,
          timeout: setTimeout(function () {
            self.cancel(upload.id, function () {})
          }, PENDING_TIMEOUT),
          upload: upload
        }
        // Not kept alive by uploads waiting for confirmation
        self.pending[upload.id].timeout.unref()
        return upload
      }

      return self.install(source, staging, names).then(function () {
        return upload
      })
    })
  }).then(function (upload) {
    return removeTempFiles().then(function () {
      cb(null, upload)
    })
  }, function (err) {
    return Promise.all([
      removeTempFiles(),
      staging ? fs.promises.rm(staging, { recursive: true, force: true }) : null,
      staging ? fs.promises.rm(staging + '-mod', { recursive: true, force: true }) : null,
      staging ? fs.promises.rm(staging + '-unwrapped', { recursive: true, force: true }) : null
    ]).then(function () {
      cb(err)
    })
  })
}

// Moves the staged mods into the mod folder, existing mods are replaced by renaming,
// so a mod is never half written
ModUploads.prototype.install = function (source, staging, names) {
  var self = this
  var root = source.options.root

  return names.reduce(function (previous, name) {
    return previous.then(function () {
      var target = path.join(root, name)
      var old = path.join(root, OLD_PREFIX + randomId() + '-' + name)

      return isDirectory(target).then(function (exists) {
        return exists ? fs.promises.rename(target, old) : null
      }).then(function () {
        return fs.promises.rename(path.join(staging, name), target)
      }).then(function () {
        return fs.promises.rm(old, { recursive: true, force: true })
      })
    })
  }, Promise.resolve()).then(function () {
    return fs.promises.rm(staging, { recursive: true, force: true })
  }).then(function () {
    // Done once the mods are listed again, the new mods can be added to servers then
    return new Promise(function (resolve) {
      self.mods.updateMods(function () {
        resolve()
      })
    })
  })
}

// Replaces the existing mods with a pending upload
ModUploads.prototype.confirm = function (id, cb) {
  var pending = this.pending[id]

  if (!pending) {
    var err = new Error('Upload not found, it expired or was already handled')
    err.notFound = true
    return cb(err)
  }

  delete this.pending[id]
  clearTimeout(pending.timeout)
  this.install(pending.source, pending.staging, pending.names).then(function () {
    cb(null, pending.upload)
  }, cb)
}

// Removes a pending upload without changing the mods
ModUploads.prototype.cancel = function (id, cb) {
  var pending = this.pending[id]

  if (!pending) {
    var err = new Error('Upload not found, it expired or was already handled')
    err.notFound = true
    return cb(err)
  }

  delete this.pending[id]
  clearTimeout(pending.timeout)
  fs.promises.rm(pending.staging, { recursive: true, force: true }).then(function () {
    cb(null)
  }, cb)
}

module.exports = ModUploads
