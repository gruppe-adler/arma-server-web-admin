var $ = require('jquery')
var Backbone = require('backbone')

var notifications = require('app/notifications')

var LayoutView = require('app/views/layout')
var NavigationView = require('app/views/navigation')
var ServersView = require('app/views/servers/list')
var LogsListView = require('app/views/logs/list')
var LogView = require('app/views/logs/view')
var MissionsView = require('app/views/missions/index')
var ModsView = require('app/views/mods/index')
var ServerView = require('app/views/servers/view')
var A3Sync = require('app/collections/a3sync')
var Logs = require('app/collections/logs')
var Missions = require('app/collections/missions')
var GameInstall = require('app/models/game_install')
var Mods = require('app/collections/mods')
var Settings = require('app/models/settings')
var Servers = require('app/collections/servers')

var $body = $('body')
var missions = new Missions()
var mods = new Mods()
var settings = new Settings()
var servers = new Servers()
var gameInstall = new GameInstall()
var a3sync = new A3Sync()
var layoutView = new LayoutView({ el: $body }).render()

module.exports = Backbone.Router.extend({

  routes: {
    logs: 'logs',
    'logs/:name': 'log',
    missions: 'missions',
    mods: 'mods',
    'servers/:id': 'server',
    '': 'home'
  },

  initialize: function () {
    layoutView.navigation.show(new NavigationView({ gameInstall: gameInstall, settings: settings, servers: servers }))

    var initialized = false

    /* global io */
    var socket = io.connect()
    socket.on('missions', function (_missions) {
      missions.set(_missions)
    })
    socket.on('mods', function (_mods) {
      mods.set(_mods)
    })
    socket.on('servers', function (_servers) {
      servers.set(_servers)

      if (!initialized) {
        initialized = true
        Backbone.history.start()
      }
    })
    socket.on('settings', function (_settings) {
      settings.set(_settings)
    })
    socket.on('notification', notifications.show)
    socket.on('connect_error', function (err) {
      if (err.message === 'Unauthorized') {
        notifications.error('Live updates unavailable', 'Your session has expired, reload the page to log in again')
      }
    })
    socket.on('gameInstall', function (status) {
      gameInstall.set(status)
    })
    socket.on('a3sync', function (repositories) {
      a3sync.set(repositories)
    })
  },

  home: function () {
    layoutView.content.show(new ServersView({ collection: servers }))
  },

  logs: function () {
    var logs = new Logs()
    logs.fetch()
    layoutView.content.show(new LogsListView({ collection: logs }))
  },

  log: function (name) {
    layoutView.content.show(new LogView({ name: name }))
  },

  missions: function () {
    layoutView.content.show(new MissionsView({ missions: missions }))
  },

  mods: function () {
    layoutView.content.show(new ModsView({ a3sync: a3sync, mods: mods, settings: settings }))
  },

  server: function (id) {
    var server = servers.get(id)
    if (server) {
      layoutView.content.show(new ServerView({
        model: server,
        a3sync: a3sync,
        missions: missions,
        mods: mods
      }))
    } else {
      this.navigate('#', true)
    }
  }

})
