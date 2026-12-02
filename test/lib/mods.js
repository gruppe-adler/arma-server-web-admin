var fs = require('fs')
var os = require('os')
var path = require('path')
require('should')

var Mods = require('../../lib/mods.js')

describe('Mods', function () {
  var gamePath
  var devPath

  function createMod (folder) {
    fs.mkdirSync(path.join(folder, 'addons'), { recursive: true })
  }

  function ids (list) {
    return list.map(function (mod) {
      return mod.id
    })
  }

  function posix (file) {
    return file.split(path.sep).join('/')
  }

  beforeEach(function () {
    gamePath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-mods-test-'))
    devPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-mods-dev-'))
    createMod(path.join(gamePath, 'gm'))
    createMod(path.join(gamePath, '@cba_a3'))
    createMod(path.join(gamePath, 'repo', '@ace'))
    createMod(path.join(devPath, '@dev'))
  })

  afterEach(function () {
    fs.rmSync(gamePath, { recursive: true, force: true })
    fs.rmSync(devPath, { recursive: true, force: true })
  })

  describe('localSources()', function () {
    it('should list ArmA3Sync repositories, game folder and local folders once', function () {
      var sources = Mods.localSources({
        path: gamePath,
        localMods: [devPath, gamePath],
        a3sync: [{ name: 'Adler', path: 'repo' }]
      })

      sources.map(function (source) {
        return [source.root, source.source]
      }).should.eql([
        [path.join(gamePath, 'repo'), 'a3sync'],
        [gamePath, 'local'],
        [devPath, 'local']
      ])
      sources[1].ignore.should.eql([path.join(gamePath, 'repo')])
    })

    it('should use modsPath instead of the game folder', function () {
      var sources = Mods.localSources({ path: gamePath, modsPath: 'mods' })
      sources.should.have.length(1)
      sources[0].should.have.properties({ root: path.join(gamePath, 'mods'), legacyRoot: path.join(gamePath, 'mods') })
    })
  })

  describe('updateMods()', function () {
    it('should list Creator DLCs, Workshop mods and local mods together', function (done) {
      var mods = new Mods({
        path: gamePath,
        localMods: [devPath],
        a3sync: [{ name: 'Adler', path: 'repo' }],
        steam: {}
      })
      mods.workshop.workshop.mods = function (cb) {
        cb(null, [{ id: '450814997', name: 'CBA_A3', path: '/steam/450814997' }])
      }

      var emitted = 0
      mods.on('mods', function () {
        emitted++
      })

      mods.updateMods(function (err, list) {
        ;(err === null).should.be.true()
        emitted.should.eql(1)
        ids(list).should.eql(['gm', '450814997', 'repo/@ace', '@cba_a3', posix(path.join(devPath, '@dev'))])
        mods.find('repo/@ace').should.have.properties({ source: 'a3sync', repository: 'Adler', addonName: '@ace' })
        mods.find('450814997').should.have.property('source', 'workshop')
        done()
      })
    })

    it('should not download or search without Steam Workshop', function () {
      var mods = new Mods({ path: gamePath })
      ;(mods.download === undefined).should.be.true()
      ;(mods.search === undefined).should.be.true()
    })
  })

  describe('find()', function () {
    it('should find mods by id relative to modsPath of older servers', function (done) {
      var mods = new Mods({ path: gamePath, modsPath: 'repo' })
      mods.updateMods(function () {
        mods.find('repo/@ace').should.equal(mods.find('@ace'))
        done()
      })
    })
  })

  describe('delete()', function () {
    it('should delete local mods from their folder', function (done) {
      var mods = new Mods({ path: gamePath, localMods: [devPath] })
      mods.updateMods(function () {
        mods.delete(posix(path.join(devPath, '@dev')), function (err) {
          ;(err === null).should.be.true()
          fs.existsSync(path.join(devPath, '@dev')).should.be.false()
          done()
        })
      })
    })

    it('should delete Workshop mods with SteamCMD manifest', function (done) {
      var mods = new Mods({ path: gamePath, steam: {} })
      mods.workshop.workshop.mods = function (cb) {
        cb(null, [{ id: '450814997', name: 'CBA_A3', path: '/steam/450814997' }])
      }
      mods.workshop.workshop.deleteMod = function (id, cb) {
        id.should.eql('450814997')
        cb(null)
      }
      mods.updateMods(function () {
        mods.delete('450814997', done)
      })
    })

    it('should not delete Creator DLCs or unknown mods', function (done) {
      var mods = new Mods({ path: gamePath })
      mods.updateMods(function () {
        mods.delete('gm', function (err) {
          err.invalid.should.be.true()
          fs.existsSync(path.join(gamePath, 'gm')).should.be.true()
          mods.delete('../..', function (err) {
            err.message.should.eql('Invalid mod: ../..')
            done()
          })
        })
      })
    })
  })
})
