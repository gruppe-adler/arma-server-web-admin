var fs = require('fs')
var os = require('os')
var path = require('path')
require('should')

var createZip = require('../helpers/zip')
var Mods = require('../../lib/mods.js')
var ModUploads = require('../../lib/mod_upload.js')

describe('ModUploads', function () {
  var gamePath
  var devPath
  var tempPath
  var mods
  var uploads

  // Uploaded file like multer stores it
  function uploadedFile (originalname, contents) {
    var file = path.join(tempPath, String(Math.random()).slice(2))
    fs.writeFileSync(file, contents)
    return { originalname: originalname, path: file }
  }

  function zipFile (name, entries) {
    return [uploadedFile(name, createZip(entries))]
  }

  function devFolders () {
    return fs.readdirSync(devPath).sort()
  }

  function upload (files, cb) {
    uploads.upload(mods.local[1].options.id, files, cb)
  }

  beforeEach(function (done) {
    gamePath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-upload-game-'))
    devPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-upload-dev-'))
    tempPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma-upload-temp-'))
    mods = new Mods({ path: gamePath, localMods: [devPath] })
    uploads = new ModUploads(mods)
    mods.updateMods(function () {
      done()
    })
  })

  afterEach(function () {
    ;[gamePath, devPath, tempPath].forEach(function (folder) {
      fs.rmSync(folder, { recursive: true, force: true })
    })
  })

  describe('zip files', function () {
    it('should install mod folders', function (done) {
      var files = zipFile('release.zip', { '@dev/': '', '@dev/addons/dev_main.pbo': 'pbo', '@dev/mod.cpp': 'name = "Dev";' })
      upload(files, function (err, result) {
        ;(err === null).should.be.true()
        mods.find(path.join(devPath, '@dev').split(path.sep).join('/')).should.have.properties({ name: 'Dev', source: 'local' })
        result.should.have.properties({ conflicts: [], folder: devPath, mods: ['@dev'], repository: null })
        devFolders().should.eql(['@dev'])
        fs.readFileSync(path.join(devPath, '@dev', 'addons', 'dev_main.pbo'), 'utf8').should.eql('pbo')
        fs.existsSync(files[0].path).should.be.false()
        done()
      })
    })

    it('should name a mod without folder after the zip file', function (done) {
      upload(zipFile('my_mod.zip', { 'addons/my_mod.pbo': 'pbo' }), function (err, result) {
        ;(err === null).should.be.true()
        result.mods.should.eql(['@my_mod'])
        fs.existsSync(path.join(devPath, '@my_mod', 'addons', 'my_mod.pbo')).should.be.true()
        done()
      })
    })

    it('should unwrap a folder around mods and add @ to mod folders', function (done) {
      upload(zipFile('build.zip', { 'release/dev/addons/a.pbo': 'a', 'release/@other/addons/b.pbo': 'b', '__MACOSX/._a': 'x' }), function (err, result) {
        ;(err === null).should.be.true()
        result.mods.sort().should.eql(['@dev', '@other'])
        devFolders().should.eql(['@dev', '@other'])
        done()
      })
    })

    it('should reject paths outside of the mod folder', function (done) {
      upload(zipFile('evil.zip', { '../evil/addons/a.pbo': 'a' }), function (err) {
        err.invalid.should.be.true()
        devFolders().should.eql([])
        fs.existsSync(path.join(path.dirname(devPath), 'evil')).should.be.false()
        done()
      })
    })

    it('should reject invalid zip files', function (done) {
      upload([uploadedFile('broken.zip', 'not a zip')], function (err) {
        err.message.should.startWith('Invalid zip file')
        devFolders().should.eql([])
        done()
      })
    })
  })

  describe('folders', function () {
    it('should install files with their paths', function (done) {
      upload([uploadedFile('@dev/addons/dev_main.pbo', 'pbo'), uploadedFile('@dev/keys/dev.bikey', 'key'), uploadedFile('@dev/.DS_Store', 'x')], function (err, result) {
        ;(err === null).should.be.true()
        result.mods.should.eql(['@dev'])
        fs.readdirSync(path.join(devPath, '@dev')).sort().should.eql(['addons', 'keys'])
        done()
      })
    })

    it('should reject paths outside of the mod folder', function (done) {
      upload([uploadedFile('../@dev/addons/a.pbo', 'a')], function (err) {
        err.invalid.should.be.true()
        devFolders().should.eql([])
        done()
      })
    })

    it('should reject folders without mod', function (done) {
      upload([uploadedFile('docs/readme.txt', 'text')], function (err) {
        err.message.should.eql('No mod found, a mod is a folder with an addons folder')
        devFolders().should.eql([])
        done()
      })
    })
  })

  describe('existing mods', function () {
    beforeEach(function () {
      fs.mkdirSync(path.join(devPath, '@dev', 'addons'), { recursive: true })
      fs.writeFileSync(path.join(devPath, '@dev', 'addons', 'old.pbo'), 'old')
    })

    it('should wait for confirmation and replace the mod', function (done) {
      upload([uploadedFile('@dev/addons/new.pbo', 'new')], function (err, result) {
        ;(err === null).should.be.true()
        result.conflicts.should.eql(['@dev'])
        fs.readdirSync(path.join(devPath, '@dev', 'addons')).should.eql(['old.pbo'])

        uploads.confirm(result.id, function (err) {
          ;(err === null).should.be.true()
          fs.readdirSync(path.join(devPath, '@dev', 'addons')).should.eql(['new.pbo'])
          devFolders().should.eql(['@dev'])
          uploads.confirm(result.id, function (err) {
            err.notFound.should.be.true()
            done()
          })
        })
      })
    })

    it('should keep the mod when cancelled', function (done) {
      upload([uploadedFile('@dev/addons/new.pbo', 'new')], function (err, result) {
        ;(err === null).should.be.true()
        uploads.cancel(result.id, function (err) {
          ;(err === null).should.be.true()
          fs.readdirSync(path.join(devPath, '@dev', 'addons')).should.eql(['old.pbo'])
          devFolders().should.eql(['@dev'])
          done()
        })
      })
    })
  })

  it('should reject unknown mod folders', function (done) {
    uploads.upload('99', [uploadedFile('@dev/addons/a.pbo', 'a')], function (err) {
      err.message.should.eql('Unknown mod folder: 99')
      done()
    })
  })

  it('should reject missing mod folders', function (done) {
    fs.rmSync(devPath, { recursive: true, force: true })
    upload([uploadedFile('@dev/addons/a.pbo', 'a')], function (err) {
      err.message.should.eql('Mod folder ' + devPath + ' does not exist')
      done()
    })
  })
})
