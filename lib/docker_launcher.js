var events = require('events')
var os = require('os')
var path = require('path')
var stream = require('stream')

// Paths in the containers are linux paths, whatever the platform of the web admin
var containerPath = path.posix

var Docker = require('./docker')

// Runs Arma servers and headless clients in their own containers instead of child processes of the
// web admin. They keep running when the web admin restarts and only see the folders in docker.mounts.

var labels = {
  instance: 'arma-server-web-admin.instance',
  server: 'arma-server-web-admin.server',
  role: 'arma-server-web-admin.role',
  folder: 'arma-server-web-admin.folder'
}

var stopTimeout = 10 // Seconds until Docker kills a server that ignores SIGTERM
var reconnectDelay = 5000
var reconnectAttempts = 12
var conflictAttempts = 10
var conflictDelay = 500

var signalNames = {}
Object.keys(os.constants.signals).forEach(function (name) {
  signalNames[os.constants.signals[name]] = name
})

function parseBytes (value) {
  if (value === undefined || value === null || value === '') {
    return undefined
  }

  var match = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*([kmgt]?)b?$/i)
  if (!match) {
    throw new Error('Invalid memory limit: ' + value)
  }

  var units = { '': 1, k: 1024, m: Math.pow(1024, 2), g: Math.pow(1024, 3), t: Math.pow(1024, 4) }
  return Math.round(parseFloat(match[1]) * units[match[2].toLowerCase()])
}

function isInside (folder, target) {
  var relative = containerPath.relative(folder, target)
  return relative === '' || (!relative.startsWith('..') && !containerPath.isAbsolute(relative))
}

// Stands in for the ChildProcess of a server: pid, stdout, stderr, kill(), 'error' and 'close' events
var ContainerProcess = function (launcher, name) {
  events.EventEmitter.call(this)
  this.launcher = launcher
  this.docker = launcher.docker
  this.name = name
  this.pid = name // Running marker of the UI and routes
  this.host = launcher.network() === 'host' ? null : name // Status queries reach the container by name
  this.stdout = new stream.PassThrough()
  this.stderr = new stream.PassThrough()
  this.running = false
  this.exited = false
  this.killRequested = false
}

ContainerProcess.prototype = Object.create(events.EventEmitter.prototype)

ContainerProcess.prototype.kill = function () {
  var self = this
  this.killRequested = true

  if (this.running && !this.exited) {
    this.docker.stopContainer(this.name, stopTimeout).catch(function (err) {
      console.error('Error stopping container ' + self.name + ':', err.message)
    })
  }

  return true
}

ContainerProcess.prototype.stats = function () {
  return this.docker.containerStats(this.name).then(function (stats) {
    var cpu = 0
    var cpuStats = stats.cpu_stats || {}
    var precpuStats = stats.precpu_stats || {}
    var cpuDelta = ((cpuStats.cpu_usage || {}).total_usage || 0) - ((precpuStats.cpu_usage || {}).total_usage || 0)
    var systemDelta = (cpuStats.system_cpu_usage || 0) - (precpuStats.system_cpu_usage || 0)
    var cpus = cpuStats.online_cpus || ((cpuStats.cpu_usage || {}).percpu_usage || []).length || 1
    if (cpuDelta > 0 && systemDelta > 0) {
      cpu = cpuDelta / systemDelta * cpus * 100
    }

    // Same as docker stats, page cache is not counted
    var memoryStats = stats.memory_stats || {}
    var details = memoryStats.stats || {}
    var cache = details.inactive_file !== undefined ? details.inactive_file : (details.total_inactive_file || 0)
    var memory = Math.max((memoryStats.usage || 0) - cache, 0)

    return { cpu: cpu, memory: memory }
  })
}

ContainerProcess.prototype.followLogs = function (params) {
  var self = this
  var ended = false

  return this.docker.containerLogs(this.name, params).then(function (output) {
    output.stdout.on('data', function (data) {
      self.stdout.write(data)
    })
    output.stderr.on('data', function (data) {
      self.stderr.write(data)
    })

    self.logsDone = new Promise(function (resolve) {
      output.stdout.on('end', function () {
        if (!ended) {
          ended = true
          resolve()
          self.logsEnded()
        }
      })
    })
  })
}

// Output stops when the container exits, otherwise the connection to Docker dropped
ContainerProcess.prototype.logsEnded = function () {
  var self = this

  setTimeout(function () {
    if (!self.exited) {
      self.followLogs({ since: Math.floor(Date.now() / 1000) }).catch(function (err) {
        console.error('Error following output of container ' + self.name + ':', err.message)
      })
    }
  }, 1000).unref()
}

ContainerProcess.prototype.watchExit = function (exit) {
  var self = this

  exit.then(function (code) {
    self.finish(code)
  }, function (err) {
    self.reconnect(err, 0)
  })
}

// Waiting for the exit failed, check if the container still runs
ContainerProcess.prototype.reconnect = function (err, attempt) {
  var self = this

  this.docker.inspectContainer(this.name).then(function (info) {
    if (info.State.Running) {
      return self.docker.waitContainer(self.name).then(function (wait) {
        self.watchExit(wait.exit)
      })
    }

    self.finish(info.State.ExitCode)
  }).catch(function (inspectErr) {
    if (inspectErr.statusCode === 404) {
      self.finish(null)
    } else if (attempt < reconnectAttempts) {
      setTimeout(function () {
        self.reconnect(err, attempt + 1)
      }, reconnectDelay).unref()
    } else {
      self.fail(err)
    }
  })
}

ContainerProcess.prototype.finish = function (code) {
  if (this.exited) {
    return
  }

  var self = this
  this.exited = true

  // Last output explains why a server exited, wait for it a little
  var timeout = new Promise(function (resolve) {
    setTimeout(resolve, 2000).unref()
  })

  Promise.race([this.logsDone || Promise.resolve(), timeout]).then(function () {
    var signal = code > 128 ? signalNames[code - 128] : null
    self.close(signal ? null : code, signal || null)
  })
}

ContainerProcess.prototype.fail = function (err) {
  if (this.exited) {
    return
  }

  this.exited = true

  if (this.listenerCount('error')) {
    this.emit('error', err)
  } else {
    console.error('Error running container ' + this.name + ':', err.message)
  }

  this.close(null, null)
}

// Closes once the container is removed, so the server can start again with the same name
ContainerProcess.prototype.close = function (code, signal) {
  var self = this
  this.stdout.end()
  this.stderr.end()

  this.docker.removeContainer(this.name).catch(function (err) {
    if (err.statusCode !== 404 && err.statusCode !== 409) { // Gone or removal in progress
      console.error('Error removing container ' + self.name + ':', err.message)
    }
  }).then(function () {
    self.emit('close', code, signal)
  })
}

var DockerLauncher = function (config, docker) {
  this.config = config
  this.options = config.docker || {}
  this.docker = docker || new Docker(this.options)
  this.prefix = this.options.name || 'arma-server'
}

DockerLauncher.prototype.network = function () {
  return this.options.network || 'host'
}

DockerLauncher.prototype.containerName = function (serverId, role) {
  var name = this.prefix + '-' + serverId + (role === 'server' ? '' : '-' + role)
  return name.replace(/[^a-zA-Z0-9_.-]/g, '-')
}

DockerLauncher.prototype.mounts = function () {
  return (this.options.mounts || []).filter(function (mount) {
    return mount && mount.source && mount.target
  })
}

// Absolute paths of the server, relative ones in its folder, that no mount brings into the container
DockerLauncher.prototype.missingMounts = function (cwd, paths) {
  var targets = this.mounts().map(function (mount) {
    return mount.target
  })

  return [cwd].concat(paths || []).map(function (file) {
    return containerPath.resolve(cwd, file)
  }).filter(function (file) {
    return !targets.some(function (target) {
      return isInside(target, file)
    })
  })
}

DockerLauncher.prototype.containerSpec = function (options) {
  var network = this.network()
  var containerLabels = {}
  containerLabels[labels.instance] = this.prefix
  containerLabels[labels.server] = options.serverId
  containerLabels[labels.role] = options.role
  if (options.folder) {
    containerLabels[labels.folder] = options.folder
  }

  var hostConfig = {
    Init: true, // Forwards SIGTERM, the server ignores it as PID 1
    CapDrop: ['ALL'],
    SecurityOpt: ['no-new-privileges'],
    Mounts: this.mounts().map(function (mount) {
      return {
        // Host folders are bind mounted, also C:\ folders of Docker Desktop, other sources are volumes
        Type: path.posix.isAbsolute(mount.source) || path.win32.isAbsolute(mount.source) ? 'bind' : 'volume',
        Source: mount.source,
        Target: mount.target,
        ReadOnly: !!mount.readOnly
      }
    }),
    NetworkMode: network
  }

  var exposedPorts
  if (options.networkOf && network !== 'host') {
    // Headless clients connect to the server at 127.0.0.1
    hostConfig.NetworkMode = 'container:' + options.networkOf
  } else if (options.ports && network !== 'host') {
    exposedPorts = {}
    hostConfig.PortBindings = {}
    options.ports.forEach(function (port) {
      exposedPorts[port + '/udp'] = {}
      hostConfig.PortBindings[port + '/udp'] = [{ HostPort: String(port) }]
    })
  }

  if (this.options.cpus) {
    hostConfig.NanoCpus = Math.round(parseFloat(this.options.cpus) * 1e9)
  }

  var memory = parseBytes(this.options.memory)
  if (memory) {
    hostConfig.Memory = memory
  }

  var env = this.options.env || {}

  return {
    Image: this.options.image,
    Entrypoint: [options.executable],
    Cmd: options.args,
    WorkingDir: options.cwd,
    User: this.options.user || undefined,
    Env: Object.keys(env).map(function (key) {
      return key + '=' + env[key]
    }),
    Labels: containerLabels,
    ExposedPorts: exposedPorts,
    HostConfig: hostConfig
  }
}

// Creates the container, pulls a missing image and replaces a stopped container of the same name
DockerLauncher.prototype.create = function (name, spec, attempt, pulled) {
  var self = this
  attempt = attempt || 0

  return this.docker.createContainer(name, spec).catch(function (err) {
    if (err.statusCode === 404 && /image/i.test(err.message) && !pulled) {
      console.log('Pulling image ' + spec.Image + ' for container ' + name)
      return self.docker.pullImage(spec.Image).then(function () {
        return self.create(name, spec, attempt, true)
      })
    }

    if (err.statusCode === 409 && attempt < conflictAttempts) {
      return self.docker.inspectContainer(name).then(function (info) {
        if (info.State.Running) {
          throw new Error('Container ' + name + ' is already running')
        }

        // A removal may already be in progress
        return self.docker.removeContainer(name).catch(function () {})
      }, function (inspectErr) {
        if (inspectErr.statusCode !== 404) {
          throw inspectErr
        }
      }).then(function () {
        return new Promise(function (resolve) {
          setTimeout(resolve, attempt ? conflictDelay : 0)
        })
      }).then(function () {
        return self.create(name, spec, attempt + 1, pulled)
      })
    }

    throw err
  })
}

// Starts a server or headless client, options: serverId, role, executable, args, cwd, paths (mods that
// must be mounted), ports (published for networks other than host), networkOf (container to share
// the network with), folder (virtual server folder to remove after a restart of the web admin)
DockerLauncher.prototype.start = function (options) {
  var self = this
  var name = this.containerName(options.serverId, options.role)
  var instance = new ContainerProcess(this, name)

  var problem = null
  if (this.config.type !== 'linux') {
    problem = 'The Docker launcher runs linux servers only, set type to linux'
  } else if (!this.options.image) {
    problem = 'The Docker launcher needs an image in docker.image'
  } else {
    var missing = this.missingMounts(options.cwd, options.paths)
    if (missing.length) {
      problem = 'Not mounted into the server container, add to docker.mounts: ' + missing.join(', ')
    }
  }

  if (problem) {
    process.nextTick(function () {
      instance.fail(new Error(problem))
    })
    return instance
  }

  this.create(name, this.containerSpec(options))
    .then(function () {
      // Wait before the start, so a server that exits at once is noticed
      return self.docker.waitContainer(name, 'next-exit')
    })
    .then(function (wait) {
      wait.exit.catch(function () {}) // Handled by watchExit once started, ends with the container otherwise

      return self.docker.startContainer(name).then(function () {
        instance.running = true

        if (instance.killRequested) {
          instance.kill()
        }

        // Output of a server that exits at once is read before the container is removed
        return instance.followLogs({}).catch(function (err) {
          console.error('Error following output of container ' + name + ':', err.message)
        }).then(function () {
          instance.watchExit(wait.exit)
        })
      })
    })
    .catch(function (err) {
      instance.fail(err)
    })

  return instance
}

// Follows a container that kept running while the web admin restarted, output from now on
DockerLauncher.prototype.attach = function (name) {
  var instance = new ContainerProcess(this, name)
  instance.running = true

  this.docker.waitContainer(name)
    .then(function (wait) {
      instance.watchExit(wait.exit)
    }, function (err) {
      instance.reconnect(err, 0)
    })

  instance.followLogs({ tail: 0 }).catch(function (err) {
    console.error('Error following output of container ' + name + ':', err.message)
  })

  return instance
}

// Containers of this web admin by server id, stopped ones are removed
DockerLauncher.prototype.runningServers = function () {
  var self = this

  return this.docker.listContainers(labels.instance + '=' + this.prefix).then(function (containers) {
    var servers = {}

    containers.forEach(function (container) {
      var name = (container.Names[0] || '').replace(/^\//, '')
      var containerLabels = container.Labels || {}

      if (container.State !== 'running') {
        self.docker.removeContainer(name).catch(function (err) {
          console.error('Error removing container ' + name + ':', err.message)
        })
        return
      }

      var serverId = containerLabels[labels.server]
      servers[serverId] = servers[serverId] || []
      servers[serverId].push({
        name: name,
        role: containerLabels[labels.role],
        folder: containerLabels[labels.folder] || null
      })
    })

    return servers
  })
}

var launchers = new WeakMap()

// Docker launcher of the config, null to start servers as child processes
DockerLauncher.forConfig = function (config) {
  if (!config || config.launcher !== 'docker') {
    return null
  }

  if (!launchers.has(config)) {
    launchers.set(config, new DockerLauncher(config))
  }

  return launchers.get(config)
}

DockerLauncher.ContainerProcess = ContainerProcess
DockerLauncher.parseBytes = parseBytes

module.exports = DockerLauncher
