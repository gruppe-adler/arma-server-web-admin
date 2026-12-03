require('should')

var DockerLauncher = require('../../lib/docker_launcher.js')
var Manager = require('../../lib/manager.js')

describe('Manager', function () {
  describe('notifications', function () {
    it('should forward server notification once', function () {
      var manager = new Manager({}, null, null)
      var first = manager._addServer({ title: 'first' })
      manager._addServer({ title: 'second' })

      var notifications = []
      manager.on('notification', function (notification) {
        notifications.push(notification)
      })

      first.emit('notification', { type: 'error', title: 'Starting first failed' })
      notifications.should.eql([{ type: 'error', title: 'Starting first failed' }])
    })
  })

  describe('attachRunningServers()', function () {
    var original = DockerLauncher.forConfig

    afterEach(function () {
      DockerLauncher.forConfig = original
    })

    it('should attach servers to their running containers', function () {
      var launcher = {
        runningServers: function () {
          return Promise.resolve({
            first: [{ name: 'arma-server-first', role: 'server', folder: null }],
            unknown: [{ name: 'arma-server-unknown', role: 'server', folder: null }]
          })
        }
      }
      DockerLauncher.forConfig = function () {
        return launcher
      }

      var manager = new Manager({ launcher: 'docker' }, null, null)
      var first = manager._addServer({ title: 'first' })
      var second = manager._addServer({ title: 'second' })
      var attached = []
      first.attach = second.attach = function (attachLauncher, containers) {
        attachLauncher.should.equal(launcher)
        attached.push([this.id, containers])
      }

      return manager.attachRunningServers().then(function () {
        attached.should.eql([['first', [{ name: 'arma-server-first', role: 'server', folder: null }]]])
      })
    })

    it('should attach nothing for child processes', function () {
      var manager = new Manager({}, null, null)
      return manager.attachRunningServers()
    })
  })
})
