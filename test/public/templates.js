var fs = require('fs')
var path = require('path')
var _ = require('underscore')
require('should')

function render (template, data) {
  var tpl = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'tpl', template), 'utf8')
  return _.template(tpl)(data)
}

var payload = '<img src=x onerror=alert(1)>'

describe('Templates', function () {
  it('should escape player names from game server queries', function () {
    var html = render('servers/players.html', {
      state: {},
      players: function () {
        return [{ name: payload, raw: { score: 1 } }]
      }
    })
    html.should.not.containEql(payload)
    html.should.containEql(_.escape(payload))
  })

  it('should escape server info from game server queries', function () {
    var html = render('servers/info.html', {
      id: 'test',
      title: 'test',
      port: 2302,
      password: '',
      mods: [],
      presetUrl: 'https://admin.example.com/presets/test.html',
      pid: 1,
      processes: [{ name: payload, cpuFormatted: '1 %', memoryFormatted: '1 MB' }],
      state: { name: payload, map: payload, raw: { game: payload }, players: [], maxplayers: 10 }
    })
    html.should.not.containEql(payload)
  })

  it('should link launcher preset on server info', function () {
    var html = render('servers/info.html', { id: 'test', title: 'test', port: 2302, mods: [], presetUrl: 'https://admin.example.com/presets/test.html', pid: null, processes: null, state: null })
    html.should.containEql('<a href="https://admin.example.com/presets/test.html" target="_blank" rel="noopener noreferrer">https://admin.example.com/presets/test.html</a>')
  })

  describe('Workshop mods', function () {
    var mod = { cdlc: false, downloading: false, id: '450814997', name: 'CBA_A3', needsUpdate: true, path: '/steam/450814997' }
    var link = 'https://steamcommunity.com/sharedfiles/filedetails/?id=450814997'

    it('should link mod to Workshop page in mods list', function () {
      var html = render('mods/list_item.html', Object.assign({ link: link, folder: null }, mod))
      html.should.containEql("<a href='" + link + "' target=_blank rel='noopener noreferrer'>CBA_A3</a>")
      html.should.containEql('Update')
    })

    it('should link mod to Workshop page in server mods', function () {
      var html = render('servers/mods/available/list_item.html', Object.assign({ link: link, folder: null, isDisabledButton: function () { return '' } }, mod))
      html.should.containEql("<a href='" + link + "' target=_blank rel='noopener noreferrer'>CBA_A3</a>")
    })
  })

  describe('Local mods', function () {
    it('should show folder and only delete button', function () {
      var html = render('mods/list_item.html', { cdlc: false, downloading: false, folder: '@ace', id: '@ace', link: 'https://steamcommunity.com/sharedfiles/filedetails/?id=463939057', name: 'ACE3', needsUpdate: false })
      html.should.containEql('>ACE3</a>')
      html.should.containEql('<small class="text-muted">@ace</small>')
      html.should.containEql('destroy')
      html.should.not.containEql('install')
    })
  })

  describe('Mod sources', function () {
    it('should label ArmA3Sync repository mods', function () {
      var html = render('mods/list_item.html', { cdlc: false, downloading: false, folder: null, id: 'repo/@ace', link: null, name: '@ace', needsUpdate: false, sourceClass: 'info', sourceLabel: 'A3Sync Adler' })
      html.should.containEql('<span class="label label-info">A3Sync Adler</span>')
    })

    it('should label sources in server mods', function () {
      var html = render('servers/mods/available/list_item.html', { cdlc: false, folder: null, link: null, name: '@dev', sourceClass: 'default', sourceLabel: 'Local', isDisabledButton: function () { return '' } })
      html.should.containEql('<span class="label label-default">Local</span>')
    })
  })

  describe('Mod upload', function () {
    it('should offer mod folders, zip files and folders', function () {
      var html = render('mods/upload/form.html', { modFolders: [{ id: '0', label: 'A3Sync Adler' }, { id: '1', label: payload }] })
      html.should.containEql('<option value="0">A3Sync Adler</option>')
      html.should.not.containEql(payload)
      html.should.containEql('accept=".zip"')
      html.should.containEql('webkitdirectory')
    })
  })

  describe('ArmA3Sync', function () {
    var repository = { autoconfigUrl: 'https://mods.example.org/adler/.a3s/autoconfig', buildDate: null, buildDateFormatted: null, building: false, built: false, error: null, name: 'Adler', revision: null, url: 'https://mods.example.org/adler/' }

    it('should explain the config without repositories', function () {
      var html = render('mods/a3sync/list.html', {})
      html.should.containEql('No ArmA3Sync repository configured')
      html.should.containEql('<code>a3sync</code>')
    })

    it('should offer building a repository', function () {
      var html = render('mods/a3sync/list_item.html', repository)
      html.should.containEql('Not built')
      html.should.containEql('Build repository')
      html.should.containEql('>https://mods.example.org/adler/.a3s/autoconfig</a>')
    })

    it('should show revision, build progress and errors', function () {
      var html = render('mods/a3sync/list_item.html', Object.assign({}, repository, { built: true, building: true, revision: 3, buildDateFormatted: 'today', error: payload }))
      html.should.containEql('3')
      html.should.containEql('Building')
      html.should.not.containEql('Build repository')
      html.should.not.containEql(payload)
    })

    it('should link autoconfig and event on server info', function () {
      var html = render('servers/info.html', { id: 'test', title: 'Main <Server>', port: 2302, mods: [], presetUrl: '', pid: null, processes: null, state: null, a3syncRepositories: [repository] })
      html.should.containEql('>https://mods.example.org/adler/.a3s/autoconfig</a>')
      html.should.containEql('select the event <strong>Main &lt;Server&gt;</strong>')
    })
  })

  describe('Creator DLCs', function () {
    var cdlc = { cdlc: true, downloading: false, folder: null, id: 'gm', link: null, name: 'Global Mobilization', needsUpdate: false, path: '/arma3/gm' }

    it('should show Creator DLC without Workshop link and buttons in mods list', function () {
      var html = render('mods/list_item.html', cdlc)
      html.should.containEql('Global Mobilization')
      html.should.containEql('Creator DLC')
      html.should.not.containEql('<a ')
    })

    it('should show selected mod name without editing', function () {
      var html = render('servers/mods/selected/list_item.html', { name: 'Global Mobilization' })
      html.should.containEql('Global Mobilization')
      html.should.not.containEql('<input')
      html.should.containEql('delete')
    })

    it('should allow adding Creator DLC to servers', function () {
      var html = render('servers/mods/available/list_item.html', Object.assign({ isDisabledButton: function () { return '' } }, cdlc))
      html.should.containEql('Creator DLC')
      html.should.containEql('add-mod')
    })
  })

  describe('Arma 3 install dialog', function () {
    var branches = [
      { name: 'public', description: '', buildId: '1', updated: null },
      { name: 'contact', description: 'Contact Build', buildId: '2', updated: null }
    ]
    var base = { installing: false, branch: null, state: null, progress: null, error: null, path: '/arma3', branches: branches }

    it('should preselect listed default branch', function () {
      var html = render('game/install.html', Object.assign({ defaultBranch: 'contact', customBranch: '' }, base))
      html.should.match(/<option value="contact" selected>/)
      html.should.match(/<option value="public" >/)
      html.should.containEql('id="custom-branch-group" style="display: none;"')
    })

    it('should preselect private default branch as custom branch', function () {
      var html = render('game/install.html', Object.assign({ defaultBranch: 'legacy', customBranch: 'legacy' }, base))
      html.should.containEql('<option value="" selected>Other branch...</option>')
      html.should.not.containEql('id="custom-branch-group" style="display: none;"')
      html.should.containEql('id="custom-branch" autocomplete="off" value="legacy"')
    })
  })

  describe('Logs', function () {
    it('should open log in viewer from list', function () {
      var html = render('logs/list_item.html', { name: 'server_2026-10-27.rpt', created: '2026-10-27T10:00:00Z', modified: '2026-10-27T10:00:00Z', formattedSize: '1 KB', size: 1024 })
      html.should.containEql("<a href='#logs/server_2026-10-27.rpt'>server_2026-10-27.rpt</a>")
      html.should.containEql('href="/api/logs/server_2026-10-27.rpt/download"')
    })

    it('should escape log name in viewer', function () {
      var html = render('logs/view.html', { name: payload })
      html.should.not.containEql(payload)
      html.should.containEql('id="log-output"')
    })
  })

  describe('Theme picker', function () {
    it('should check the selected theme', function () {
      var html = render('navigation.html', { isActiveRoute: function () { return '' }, theme: 'dark' })
      html.should.containEql('data-value="dark" role="menuitemradio" aria-checked="true"')
      html.should.containEql('data-value="light" role="menuitemradio" aria-checked="false"')
      html.should.containEql('data-value="system" role="menuitemradio" aria-checked="false"')
    })
  })
})
