var stream = require('stream')
require('should')

var DockerLauncher = require('../../lib/docker_launcher')

function dockerError (statusCode, message) {
  var err = new Error(message)
  err.statusCode = statusCode
  return err
}

// Docker client that records calls, containers exit with exits[name](code)
function fakeDocker () {
  var docker = {
    calls: [],
    createErrors: [],
    exits: {},
    exited: {},
    logs: {},
    running: {}
  }

  function record (name) {
    return function () {
      docker.calls.push([name].concat(Array.prototype.slice.call(arguments)))
    }
  }

  docker.createContainer = function (name, spec) {
    record('create')(name)
    docker.spec = spec
    var err = docker.createErrors.shift()
    return err ? Promise.reject(err) : Promise.resolve({ Id: name })
  }
  docker.waitContainer = function (name, condition) {
    record('wait')(name, condition)
    var exit = new Promise(function (resolve) {
      docker.exits[name] = function (code) {
        docker.exited[name] = true
        if (docker.logs[name]) {
          docker.logs[name].stdout.end()
          docker.logs[name].stderr.end()
        }
        resolve(code)
      }
    })
    return Promise.resolve({ exit: exit })
  }
  docker.startContainer = function (name) {
    record('start')(name)
    return Promise.resolve()
  }
  docker.stopContainer = function (name, timeout) {
    record('stop')(name, timeout)
    docker.exits[name](143)
    return Promise.resolve()
  }
  docker.removeContainer = function (name) {
    record('remove')(name)
    return Promise.resolve()
  }
  docker.inspectContainer = function (name) {
    record('inspect')(name)
    return Promise.resolve({ State: { Running: !!docker.running[name], ExitCode: 0 } })
  }
  docker.pullImage = function (image) {
    record('pull')(image)
    return Promise.resolve()
  }
  docker.containerLogs = function (name, params) {
    record('logs')(name, params)
    docker.logs[name] = { stdout: new stream.PassThrough(), stderr: new stream.PassThrough() }
    if (docker.exited[name]) { // Output of an exited container ends at once
      docker.logs[name].stdout.end()
      docker.logs[name].stderr.end()
    }
    return Promise.resolve(docker.logs[name])
  }
  docker.containerStats = function (name) {
    return Promise.resolve({
      cpu_stats: { cpu_usage: { total_usage: 3000 }, system_cpu_usage: 20000, online_cpus: 4 },
      precpu_stats: { cpu_usage: { total_usage: 1000 }, system_cpu_usage: 10000 },
      memory_stats: { usage: 5000, stats: { inactive_file: 1000 } }
    })
  }
  docker.listContainers = function (label) {
    record('list')(label)
    return Promise.resolve(docker.containers || [])
  }

  return docker
}

function config (docker) {
  return {
    launcher: 'docker',
    type: 'linux',
    docker: Object.assign({
      image: 'ghcr.io/gruppe-adler/arma-server-web-admin:latest',
      mounts: [
        { source: '/srv/arma3', target: '/arma3' },
        { source: 'workshop', target: '/steam', readOnly: true }
      ]
    }, docker)
  }
}

var serverOptions = {
  serverId: 'test',
  role: 'server',
  executable: '/arma3/arma3server_x64',
  args: ['-port=2302', '-config=configs/test'],
  cwd: '/arma3',
  paths: ['/steam/steamapps/workshop/content/107410/450814997'],
  ports: [2302, 2303]
}

function closed (instance) {
  return new Promise(function (resolve) {
    instance.on('close', function (code, signal) {
      resolve([code, signal])
    })
  })
}

function waitFor (check) {
  return new Promise(function (resolve) {
    var interval = setInterval(function () {
      if (check()) {
        clearInterval(interval)
        resolve()
      }
    }, 1)
  })
}

describe('DockerLauncher', function () {
  describe('forConfig()', function () {
    it('should not launch with Docker by default', function () {
      ;(DockerLauncher.forConfig({}) === null).should.be.true()
    })

    it('should keep one launcher per config', function () {
      var dockerConfig = config({})
      DockerLauncher.forConfig(dockerConfig).should.equal(DockerLauncher.forConfig(dockerConfig))
    })
  })

  describe('containerSpec()', function () {
    it('should run unprivileged with init, mounts and limits on host network', function () {
      var launcher = new DockerLauncher(config({ cpus: '2', memory: '8g', user: '1000:1000', env: { TZ: 'UTC' } }), fakeDocker())
      var spec = launcher.containerSpec(serverOptions)

      spec.Image.should.equal('ghcr.io/gruppe-adler/arma-server-web-admin:latest')
      spec.Entrypoint.should.eql(['/arma3/arma3server_x64'])
      spec.Cmd.should.eql(['-port=2302', '-config=configs/test'])
      spec.WorkingDir.should.equal('/arma3')
      spec.User.should.equal('1000:1000')
      spec.Env.should.eql(['TZ=UTC'])
      spec.Labels.should.eql({
        'arma-server-web-admin.instance': 'arma-server',
        'arma-server-web-admin.server': 'test',
        'arma-server-web-admin.role': 'server'
      })
      spec.HostConfig.should.eql({
        Init: true,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
        Mounts: [
          { Type: 'bind', Source: '/srv/arma3', Target: '/arma3', ReadOnly: false },
          { Type: 'volume', Source: 'workshop', Target: '/steam', ReadOnly: true }
        ],
        NetworkMode: 'host',
        NanoCpus: 2e9,
        Memory: 8 * Math.pow(1024, 3)
      })
      ;(spec.ExposedPorts === undefined).should.be.true()
    })

    it('should publish ports of servers on other networks', function () {
      var launcher = new DockerLauncher(config({ network: 'arma' }), fakeDocker())
      var spec = launcher.containerSpec(serverOptions)

      spec.HostConfig.NetworkMode.should.equal('arma')
      spec.ExposedPorts.should.eql({ '2302/udp': {}, '2303/udp': {} })
      spec.HostConfig.PortBindings.should.eql({ '2302/udp': [{ HostPort: '2302' }], '2303/udp': [{ HostPort: '2303' }] })
    })

    it('should share the network of the server with headless clients', function () {
      var launcher = new DockerLauncher(config({ network: 'arma' }), fakeDocker())
      var spec = launcher.containerSpec(Object.assign({}, serverOptions, { role: 'hc_1', ports: null, networkOf: 'arma-server-test' }))

      spec.HostConfig.NetworkMode.should.equal('container:arma-server-test')
      ;(spec.HostConfig.PortBindings === undefined).should.be.true()
    })
  })

  describe('missingMounts()', function () {
    it('should list paths outside of mounts', function () {
      var launcher = new DockerLauncher(config({}), fakeDocker())
      launcher.missingMounts('/arma3', ['gm', '/steam/mod', '/home/node/mods/@ace', '/arma30']).should.eql(['/home/node/mods/@ace', '/arma30'])
      launcher.missingMounts('/tmp/arma-server-x', []).should.eql(['/tmp/arma-server-x'])
    })
  })

  describe('containerName()', function () {
    it('should only use characters allowed by Docker', function () {
      var launcher = new DockerLauncher(config({ name: 'aswa' }), fakeDocker())
      launcher.containerName('my~server(1)', 'hc_1').should.equal('aswa-my-server-1--hc_1')
    })
  })

  describe('start()', function () {
    it('should start the container after waiting for it and pass its output', function () {
      var docker = fakeDocker()
      var instance = new DockerLauncher(config({}), docker).start(serverOptions)
      var output = []
      instance.stdout.on('data', function (data) {
        output.push(data.toString())
      })
      var close = closed(instance)

      instance.pid.should.equal('arma-server-test')
      ;(instance.host === null).should.be.true()

      return waitFor(function () {
        return docker.logs['arma-server-test']
      }).then(function () {
        docker.calls.slice(0, 3).should.eql([
          ['create', 'arma-server-test'],
          ['wait', 'arma-server-test', 'next-exit'],
          ['start', 'arma-server-test']
        ])
        docker.logs['arma-server-test'].stdout.write('Loading\n')
        docker.exits['arma-server-test'](0)
        return close
      }).then(function (result) {
        result.should.eql([0, null])
        output.should.eql(['Loading\n'])
        docker.calls[docker.calls.length - 1].should.eql(['remove', 'arma-server-test'])
      })
    })

    it('should report signals from exit codes', function () {
      var docker = fakeDocker()
      var instance = new DockerLauncher(config({}), docker).start(serverOptions)
      var close = closed(instance)

      return waitFor(function () {
        return docker.logs['arma-server-test']
      }).then(function () {
        docker.exits['arma-server-test'](139)
        return close
      }).then(function (result) {
        result.should.eql([null, 'SIGSEGV'])
      })
    })

    it('should stop the container on kill', function () {
      var docker = fakeDocker()
      var instance = new DockerLauncher(config({}), docker).start(serverOptions)
      var close = closed(instance)
      instance.kill()

      return close.then(function (result) {
        result.should.eql([null, 'SIGTERM'])
        docker.calls.should.containEql(['stop', 'arma-server-test', 10])
      })
    })

    it('should fail without creating a container for paths outside of mounts', function () {
      var docker = fakeDocker()
      var instance = new DockerLauncher(config({}), docker).start(Object.assign({}, serverOptions, { paths: ['/home/node/mods/@ace'] }))
      var errors = []
      instance.on('error', function (err) {
        errors.push(err.message)
      })

      return closed(instance).then(function (result) {
        result.should.eql([null, null])
        errors.should.eql(['Not mounted into the server container, add to docker.mounts: /home/node/mods/@ace'])
        docker.calls.should.not.containEql(['create', 'arma-server-test'])
      })
    })

    it('should fail when Docker refuses the start', function () {
      var docker = fakeDocker()
      docker.startContainer = function () {
        return Promise.reject(dockerError(400, 'exec: "/arma3/arma3server_x64": no such file or directory'))
      }
      var instance = new DockerLauncher(config({}), docker).start(serverOptions)
      var errors = []
      instance.on('error', function (err) {
        errors.push(err.message)
      })

      return closed(instance).then(function () {
        errors.should.eql(['exec: "/arma3/arma3server_x64": no such file or directory'])
        docker.calls[docker.calls.length - 1].should.eql(['remove', 'arma-server-test'])
      })
    })

    it('should replace a stopped container of the same name', function () {
      var docker = fakeDocker()
      docker.createErrors.push(dockerError(409, 'Conflict'))
      new DockerLauncher(config({}), docker).start(serverOptions)

      return waitFor(function () {
        return docker.logs['arma-server-test']
      }).then(function () {
        docker.calls.slice(0, 4).should.eql([
          ['create', 'arma-server-test'],
          ['inspect', 'arma-server-test'],
          ['remove', 'arma-server-test'],
          ['create', 'arma-server-test']
        ])
      })
    })

    it('should not replace a running container of the same name', function () {
      var docker = fakeDocker()
      docker.running['arma-server-test'] = true
      docker.createErrors.push(dockerError(409, 'Conflict'))
      var instance = new DockerLauncher(config({}), docker).start(serverOptions)
      var errors = []
      instance.on('error', function (err) {
        errors.push(err.message)
      })

      return closed(instance).then(function () {
        errors.should.eql(['Container arma-server-test is already running'])
      })
    })

    it('should pull a missing image', function () {
      var docker = fakeDocker()
      docker.createErrors.push(dockerError(404, 'No such image: ghcr.io/gruppe-adler/arma-server-web-admin:latest'))
      new DockerLauncher(config({}), docker).start(serverOptions)

      return waitFor(function () {
        return docker.logs['arma-server-test']
      }).then(function () {
        docker.calls.slice(0, 3).should.eql([
          ['create', 'arma-server-test'],
          ['pull', 'ghcr.io/gruppe-adler/arma-server-web-admin:latest'],
          ['create', 'arma-server-test']
        ])
      })
    })
  })

  describe('stats()', function () {
    it('should calculate cpu and memory like docker stats', function () {
      var instance = new DockerLauncher(config({}), fakeDocker()).attach('arma-server-test')
      return instance.stats().then(function (stats) {
        stats.should.eql({ cpu: 80, memory: 4000 })
      })
    })
  })

  describe('attach()', function () {
    it('should follow new output and the exit of a running container', function () {
      var docker = fakeDocker()
      var instance = new DockerLauncher(config({}), docker).attach('arma-server-test')
      var close = closed(instance)

      return waitFor(function () {
        return docker.logs['arma-server-test'] && docker.exits['arma-server-test']
      }).then(function () {
        docker.calls.should.containEql(['logs', 'arma-server-test', { tail: 0 }])
        docker.exits['arma-server-test'](1)
        return close
      }).then(function (result) {
        result.should.eql([1, null])
      })
    })
  })

  describe('runningServers()', function () {
    it('should group running containers by server and remove stopped ones', function () {
      var docker = fakeDocker()
      docker.containers = [
        { Names: ['/arma-server-test'], State: 'running', Labels: { 'arma-server-web-admin.server': 'test', 'arma-server-web-admin.role': 'server', 'arma-server-web-admin.folder': '/virtual/arma-server-1' } },
        { Names: ['/arma-server-test-hc_1'], State: 'running', Labels: { 'arma-server-web-admin.server': 'test', 'arma-server-web-admin.role': 'hc_1' } },
        { Names: ['/arma-server-old'], State: 'exited', Labels: { 'arma-server-web-admin.server': 'old', 'arma-server-web-admin.role': 'server' } }
      ]

      return new DockerLauncher(config({}), docker).runningServers().then(function (servers) {
        docker.calls[0].should.eql(['list', 'arma-server-web-admin.instance=arma-server'])
        servers.should.eql({
          test: [
            { name: 'arma-server-test', role: 'server', folder: '/virtual/arma-server-1' },
            { name: 'arma-server-test-hc_1', role: 'hc_1', folder: null }
          ]
        })
        docker.calls.should.containEql(['remove', 'arma-server-old'])
      })
    })
  })

  describe('parseBytes()', function () {
    it('should parse sizes with units', function () {
      DockerLauncher.parseBytes('512m').should.equal(512 * 1024 * 1024)
      DockerLauncher.parseBytes(1024).should.equal(1024)
      ;(DockerLauncher.parseBytes('') === undefined).should.be.true()
      ;(function () {
        DockerLauncher.parseBytes('lots')
      }).should.throw('Invalid memory limit: lots')
    })
  })
})
