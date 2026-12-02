var fs = require('fs')
var os = require('os')
var path = require('path')
require('should')

var A3Sync = require('../../lib/a3sync.js')

function libInstalled () {
  try {
    require.resolve('arma3sync-lib/dist/service/A3sDirectory')
    return true
  } catch (err) {
    return false
  }
}

describe('A3Sync', function () {
  var repoPath
  var a3sync
  var repository

  var mods = {
    find: function (id) {
      return {
        'repo/@ace': { id: 'repo/@ace', addonName: '@ace', repository: 'Adler', source: 'a3sync' },
        'repo/@cba_a3': { id: 'repo/@cba_a3', addonName: '@cba_a3', repository: 'Adler', source: 'a3sync' },
        'other/@tfar': { id: 'other/@tfar', addonName: '@tfar', repository: 'Other', source: 'a3sync' },
        450814997: { id: '450814997', source: 'workshop' },
        '@dev': { id: '@dev', addonName: '@dev', source: 'local' }
      }[id]
    }
  }

  var servers = [
    { id: 'main', title: 'Main', port: 2302, mods: ['450814997', 'repo/@ace', 'repo/@cba_a3', '@dev', 'missing'] },
    { id: 'training', title: 'Training', port: 2402, mods: ['other/@tfar', 'gm'] }
  ]

  beforeEach(function () {
    repoPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-a3sync-test-'))
    fs.mkdirSync(path.join(repoPath, '@ace', 'addons'), { recursive: true })
    fs.writeFileSync(path.join(repoPath, '@ace', 'addons', 'ace_main.pbo'), 'pbo')
    a3sync = new A3Sync({ a3sync: [{ name: 'Adler', path: repoPath, url: 'https://mods.example.org/adler' }] })
    repository = a3sync.find('Adler')
  })

  afterEach(function () {
    fs.rmSync(repoPath, { recursive: true, force: true })
  })

  describe('status()', function () {
    it('should list repositories with autoconfig URL before the first build', function () {
      a3sync.status().should.eql([{
        autoconfigUrl: 'https://mods.example.org/adler/.a3s/autoconfig',
        buildDate: null,
        building: false,
        built: false,
        error: null,
        name: 'Adler',
        revision: null,
        url: 'https://mods.example.org/adler/'
      }])
    })
  })

  describe('serverEvents()', function () {
    it('should create one event per server with its mods of the repository', function () {
      repository.serverEvents(servers, mods).should.eql([{
        addonNames: { '@ace': false, '@cba_a3': false },
        description: A3Sync.EVENT_MARKER + 'main',
        name: 'Main',
        server: servers[0],
        userconfigFolderNames: {}
      }])
    })

    it('should join the server of an event as favorite without password', function () {
      var event = repository.serverEvents(servers, mods)[0]
      repository.favoriteServer(event).should.eql({ ipAddress: 'mods.example.org', modsetName: 'Main', name: 'Main', password: '', port: 2302, repositoryName: 'Adler', selected: false })
      repository.serverHost = '203.0.113.5'
      repository.favoriteServer(event).ipAddress.should.eql('203.0.113.5')
    })
  })

  describe('writeEvents()', function () {
    it('should not write events before the repository is built', function () {
      return repository.writeEvents(servers, mods).then(function (written) {
        written.should.be.false()
        fs.existsSync(path.join(repoPath, '.a3s')).should.be.false()
      })
    })
  })

  describe('build()', function () {
    it('should fail for missing repository folders', function () {
      fs.rmSync(repoPath, { recursive: true, force: true })
      var notification = null
      a3sync.on('notification', function (n) {
        notification = n
      })
      return a3sync.build('Adler', servers, mods).then(function () {
        throw new Error('build should fail')
      }, function (err) {
        err.code.should.eql('ENOENT')
        notification.should.have.properties({ type: 'error', title: 'Building ArmA3Sync repository Adler failed' })
        repository.status().should.have.properties({ building: false, error: err.message })
      })
    })

    it('should not build unknown repositories', function () {
      return a3sync.build('Other', servers, mods).then(function () {
        throw new Error('build should fail')
      }, function (err) {
        err.notFound.should.be.true()
      })
    })

    it('should not build a repository twice at once', function () {
      repository.building = true
      return repository.build(servers, mods).then(function () {
        throw new Error('build should fail')
      }, function (err) {
        err.building.should.be.true()
      })
    })
  })

  describe('with arma3sync-lib', function () {
    var zsyncFiles

    before(function () {
      if (!libInstalled()) {
        console.log('      arma3sync-lib is not installed, skipping repository builds')
        this.skip()
      }
    })

    beforeEach(function () {
      zsyncFiles = []
      repository.zsyncmake = function (file) {
        zsyncFiles.push(file)
        // Not empty, empty .zsync files are written again like interrupted ones
        fs.writeFileSync(path.join(repoPath, file + '.zsync'), 'zsync')
        return Promise.resolve()
      }
    })

    it('should build repository files, autoconfig and server events', function () {
      return a3sync.build('Adler', servers, mods).then(function (status) {
        status.should.have.properties({ built: true, building: false, error: null, revision: 1 })
        ;['autoconfig', 'changelogs', 'events', 'serverinfo', 'sync'].forEach(function (file) {
          fs.existsSync(path.join(repoPath, '.a3s', file)).should.be.true()
        })
        zsyncFiles.should.eql(['/@ace/addons/ace_main.pbo'])

        var directory = repository.services().directory
        return Promise.all([directory.getAutoconfig(), directory.getEvents()])
      }).then(function (results) {
        var autoconfig = results[0]
        autoconfig.repositoryName.should.eql('Adler')
        autoconfig.protocole.should.have.properties({ url: 'mods.example.org/adler', port: '443' })
        autoconfig.favoriteServers.should.eql([{ ipAddress: 'mods.example.org', modsetName: 'Main', name: 'Main', password: '', port: 2302, repositoryName: 'Adler', selected: false }])
        results[1].list.map(function (event) {
          return event.name
        }).should.eql(['Main'])
      })
    })

    it('should keep other events and favorites and replace own ones', function () {
      var directory
      var friday = { ipAddress: '198.51.100.1', modsetName: 'Friday', name: 'Friday', password: 'secret', port: 2302, repositoryName: 'Adler', selected: true }
      return repository.build([], mods).then(function () {
        directory = repository.services().directory
        return directory.getAutoconfig()
      }).then(function (autoconfig) {
        autoconfig.favoriteServers = [friday]
        return Promise.all([
          directory.setEvents({ list: [{ name: 'Friday', description: 'Made in ArmA3Sync', addonNames: { '@ace': true }, userconfigFolderNames: {} }] }),
          directory.setAutoconfig(repository.autoconfigWithFavorites(autoconfig, [], []))
        ])
      }).then(function () {
        return repository.writeEvents(servers, mods)
      }).then(function (written) {
        written.should.be.true()
        return repository.writeEvents(servers, mods)
      }).then(function (written) {
        written.should.be.false()
        return repository.writeEvents([{ id: 'main', title: 'Renamed', port: 2302, mods: ['repo/@ace'] }], mods)
      }).then(function () {
        return repository.services().directory.getEvents()
      }).then(function (events) {
        events.list.map(function (event) {
          return [event.name, Object.keys(event.addonNames)]
        }).should.eql([['Friday', ['@ace']], ['Renamed', ['@ace']]])
        return repository.services().directory.getAutoconfig()
      }).then(function (autoconfig) {
        autoconfig.favoriteServers.map(function (favorite) {
          return [favorite.name, favorite.modsetName, favorite.password]
        }).should.eql([['Friday', 'Friday', 'secret'], ['Renamed', 'Renamed', '']])
      })
    })

    it('should not publish uploads waiting for confirmation', function () {
      var ModUploads = require('../../lib/mod_upload.js')
      var staged = path.join(repoPath, ModUploads.STAGING_PREFIX + 'test', '@ace', 'addons')
      fs.mkdirSync(staged, { recursive: true })
      fs.writeFileSync(path.join(staged, 'new.pbo'), 'pbo')
      return a3sync.build('Adler', servers, mods).then(function () {
        zsyncFiles.should.eql(['/@ace/addons/ace_main.pbo'])
      })
    })

    it('should write the connection of a changed url with the events', function () {
      return repository.build(servers, mods).then(function () {
        var moved = new A3Sync({ a3sync: [{ name: 'Adler', path: repoPath, url: 'http://203.0.113.5:8080/a3sync/Adler/' }] }).find('Adler')
        return moved.writeEvents([{ id: 'main', title: 'Main', port: 2402, mods: ['repo/@ace'] }], mods).then(function () {
          return moved.services().directory.getAutoconfig()
        })
      }).then(function (autoconfig) {
        autoconfig.protocole.should.have.properties({ url: '203.0.113.5/a3sync/Adler', port: '8080', login: 'anonymous' })
        autoconfig.protocole.protocolType.name.should.eql('HTTP')
        autoconfig.favoriteServers.map(function (favorite) {
          return [favorite.ipAddress, favorite.port]
        }).should.eql([['203.0.113.5', 2402]])
      })
    })

    it('should write the .zsync files again after the url changed', function () {
      return repository.build(servers, mods).then(function () {
        return repository.build(servers, mods)
      }).then(function () {
        zsyncFiles.should.eql(['/@ace/addons/ace_main.pbo'])
        repository.url = 'https://mods.example.org/moved/'
        return repository.build(servers, mods)
      }).then(function () {
        zsyncFiles.should.eql(['/@ace/addons/ace_main.pbo', '/@ace/addons/ace_main.pbo'])
        return repository.services().directory.getAutoconfig()
      }).then(function (autoconfig) {
        autoconfig.protocole.url.should.eql('mods.example.org/moved')
      })
    })

    it('should count revisions and read them after a restart', function () {
      return repository.build(servers, mods).then(function () {
        return repository.build(servers, mods)
      }).then(function (status) {
        status.revision.should.eql(2)
        var restarted = new A3Sync({ a3sync: [{ name: 'Adler', path: repoPath, url: 'https://mods.example.org/adler' }] })
        return restarted.refresh()
      }).then(function (status) {
        status[0].should.have.properties({ built: true, revision: 2 })
      })
    })
  })
})
