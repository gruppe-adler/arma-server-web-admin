var _ = require('underscore')
var Marionette = require('marionette')
var sweetAlert = require('sweet-alert')

var tpl = require('tpl/servers/info.html')

module.exports = Marionette.LayoutView.extend({
  template: _.template(tpl),

  events: {
    'click #start': 'start',
    'click #stop': 'stop'
  },

  start: function (event) {
    var self = this
    event.preventDefault()

    this.model.start(function (err) {
      if (err) {
        sweetAlert({
          title: 'Error',
          text: err.responseText,
          type: 'error'
        })
        return
      }

      self.render()
    })
  },

  stop: function (event) {
    var self = this
    event.preventDefault()
    sweetAlert({
      title: 'Are you sure?',
      text: 'The server will stopped.',
      type: 'warning',
      showCancelButton: true,
      confirmButtonClass: 'btn-warning',
      confirmButtonText: 'Yes, stop it!'
    },
    function () {
      event.preventDefault()

      self.model.stop(function (err) {
        if (err) {
          sweetAlert({
            title: 'Error',
            text: err.responseText,
            type: 'error'
          })
          return
        }

        self.render()
      })
    })
  },

  templateHelpers: function () {
    var self = this
    var mods = self.model.get('mods').map(function (id) {
      return self.options.mods.findMod(id)
    }).filter(function (mod) {
      return mod
    })
    var repositoryNames = _.uniq(mods.map(function (mod) {
      return mod.get('repository')
    }).filter(function (name) {
      return name
    }))

    return {
      a3syncRepositories: (self.options.a3sync ? self.options.a3sync.toJSON() : []).filter(function (repository) {
        return repositoryNames.indexOf(repository.name) >= 0
      }),
      presetUrl: window.location.origin + '/presets/' + encodeURIComponent(self.model.get('id')) + '.html',
      mods: mods.map(function (mod) {
        return mod.get('name')
      })
    }
  }
})
