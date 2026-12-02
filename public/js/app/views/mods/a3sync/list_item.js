var $ = require('jquery')
var _ = require('underscore')
var Marionette = require('marionette')

var notifications = require('app/notifications')
var tpl = require('tpl/mods/a3sync/list_item.html')

module.exports = Marionette.ItemView.extend({
  tagName: 'tr',
  template: _.template(tpl),

  events: {
    'click .build': 'build'
  },

  modelEvents: {
    change: 'render'
  },

  templateHelpers: function () {
    var buildDate = this.model.get('buildDate')
    return {
      buildDateFormatted: buildDate ? new Date(buildDate).toLocaleString() : null
    }
  },

  build: function (event) {
    var self = this
    event.preventDefault()

    // Building state and result arrive over the socket
    $.ajax({
      url: '/api/a3sync/' + encodeURIComponent(this.model.get('name')) + '/build',
      type: 'POST',
      error: function (resp) {
        notifications.requestError('Building ' + self.model.get('name') + ' failed', resp)
      }
    })
  }
})
