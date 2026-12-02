var path = require('path')
require('should')

var SteamMods = require('../../lib/steam_mods.js')

var dummyMods = [
  {
    id: 'test',
    name: 'test'
  }
]

describe('SteamMods', function () {
  describe('find()', function () {
    it('should find mod', function () {
      var steamMods = new SteamMods({})
      steamMods.mods = dummyMods
      var mod = steamMods.find('test')
      mod.should.eql(dummyMods[0])
    })
  })

  describe('Steam Workshop ids', function () {
    it('should not delete paths outside of Workshop folder', function (done) {
      var steamMods = new SteamMods({ steam: {} })
      steamMods.workshop.deleteMod = function () {
        done(new Error('deleteMod should not be called'))
      }
      steamMods.delete('../..', function (err) {
        err.message.should.eql('Invalid Steam Workshop ID: ../..')
        done()
      })
    })

    it('should not pass invalid ids to SteamCMD', function (done) {
      var steamMods = new SteamMods({ steam: {} })
      steamMods.workshop.downloadMod = function () {
        done(new Error('downloadMod should not be called'))
      }
      steamMods.download('1 +quit', function (err) {
        err.message.should.eql('Invalid Steam Workshop ID: 1 +quit')
        done()
      })
    })
  })

  describe('download()', function () {
    it('should notify about failed download', function (done) {
      var steamMods = new SteamMods({ steam: {} })
      steamMods.mods = [{ id: '450814997', name: 'CBA_A3' }]
      steamMods.workshop.downloadMod = function (id, cb) {
        cb(new Error('steamcmd failed with status code 127'))
      }
      steamMods.workshop.mods = function () {}
      steamMods.on('notification', function (notification) {
        notification.should.eql({
          type: 'error',
          title: 'Downloading CBA_A3 failed',
          message: 'steamcmd failed with status code 127'
        })
        done()
      })
      steamMods.download('450814997')
    })
  })

  describe('updateMods()', function () {
    var workshopMod = { id: '450814997', name: 'CBA_A3', path: '/steam/450814997' }

    it('should list Workshop mods with their source', function (done) {
      var steamMods = new SteamMods({ steam: {} })
      steamMods.workshop.mods = function (cb) {
        cb(null, [workshopMod])
      }
      steamMods.updateMods(function (err, mods) {
        ;(err === null).should.be.true()
        mods.should.eql([Object.assign({ source: 'workshop' }, workshopMod)])
        done()
      })
    })

    it('should keep Workshop mods when Steam cannot be reached', function (done) {
      var steamMods = new SteamMods({ steam: {} })
      steamMods.mods = [workshopMod]
      steamMods.workshop.mods = function (cb) {
        cb(new Error('Steam API unavailable'))
      }
      steamMods.on('notification', function () {})
      steamMods.on('mods', function (mods) {
        mods.map(function (mod) {
          return mod.id
        }).should.eql(['450814997'])
        done()
      })
      steamMods.updateMods()
    })

    it('should notify when mods cannot be loaded', function (done) {
      var steamMods = new SteamMods({ steam: {} })
      steamMods.workshop.mods = function (cb) {
        cb(new Error('Steam API unavailable'))
      }
      steamMods.on('notification', function (notification) {
        notification.should.have.property('message', 'Steam API unavailable')
        done()
      })
      steamMods.updateMods()
    })

    var emptySteamPath = path.join(__dirname, '..', 'resources', 'steam')

    it('should have no mods before first download', function (done) {
      var steamMods = new SteamMods({ steam: { path: emptySteamPath } })
      steamMods.on('mods', function (mods) {
        mods.should.eql([])
        done()
      })
      steamMods.updateMods()
    })

    it('should list first download while downloading', function (done) {
      var steamMods = new SteamMods({ steam: { path: emptySteamPath } })
      steamMods.workshop.currentDownloads['450814997'] = true
      steamMods.on('mods', function (mods) {
        mods.should.eql([{ downloading: true, id: '450814997', name: '450814997', needsUpdate: true, path: null, source: 'workshop' }])
        done()
      })
      steamMods.updateMods()
    })
  })
})
