var childProcess = require('child_process')
require('should')

var launchArgs = require('../../lib/launch_args')

// arma-server with spawn replaced, it keeps the spawn of child_process from when it was loaded
function armaServerSpawning (spawned) {
  var original = childProcess.spawn
  var srcFolder = require.resolve('arma-server').replace(/index\.js$/, '')
  var cached = Object.keys(require.cache).filter(function (file) {
    return file.startsWith(srcFolder)
  })
  var saved = {}
  cached.forEach(function (file) {
    saved[file] = require.cache[file]
    delete require.cache[file]
  })

  childProcess.spawn = function (command, args, options) {
    spawned.push({ command: command, args: args, cwd: options.cwd })
  }

  try {
    return require('arma-server')
  } finally {
    childProcess.spawn = original
    Object.keys(require.cache).filter(function (file) {
      return file.startsWith(srcFolder)
    }).forEach(function (file) {
      delete require.cache[file]
    })
    Object.assign(require.cache, saved)
  }
}

describe('launch args', function () {
  var spawned
  var ArmaServer

  beforeEach(function () {
    spawned = []
    ArmaServer = armaServerSpawning(spawned)
  })

  var serverOptions = [
    { game: 'arma3_x64', platform: 'linux', path: '/arma3', config: 'test' },
    {
      game: 'arma3_x64',
      platform: 'linux',
      path: '/arma3',
      config: 'test',
      filePatching: true,
      mods: ['@ace', 'gm'],
      parameters: ['-noSound', '-limitFPS=50'],
      port: 2402,
      serverMods: ['@server']
    }
  ]

  serverOptions.forEach(function (options, idx) {
    it('should match arguments of the server process ' + (idx + 1), function () {
      var server = new ArmaServer.Server(Object.assign({}, options))
      server.start()
      launchArgs.server(server).should.eql(spawned[0].args)
    })
  })

  var headlessOptions = [
    { game: 'arma3_x64', platform: 'linux', path: '/arma3' },
    {
      game: 'arma3_x64',
      platform: 'linux',
      path: '/arma3',
      filePatching: true,
      host: '127.0.0.1',
      mods: ['@ace'],
      parameters: ['-noSound'],
      password: 'secret',
      port: 2402
    }
  ]

  headlessOptions.forEach(function (options, idx) {
    it('should match arguments of the headless client process ' + (idx + 1), function () {
      var headless = new ArmaServer.Headless(Object.assign({}, options))
      headless.start()
      launchArgs.headless(headless).should.eql(spawned[0].args)
    })
  })
})
