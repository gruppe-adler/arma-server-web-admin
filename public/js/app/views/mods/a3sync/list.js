var _ = require('underscore')
var Marionette = require('marionette')

var ListItemView = require('app/views/mods/a3sync/list_item')
var tpl = require('tpl/mods/a3sync/list.html')

module.exports = Marionette.CompositeView.extend({
  childView: ListItemView,
  childViewContainer: 'tbody',
  template: _.template(tpl),

  collectionEvents: {
    update: 'toggle',
    reset: 'toggle'
  },

  onRender: function () {
    this.toggle()
  },

  // Explains the config without ArmA3Sync repositories
  toggle: function () {
    var empty = this.collection.length === 0
    this.$('.a3sync-empty').toggle(empty)
    this.$('table').toggle(!empty)
  }
})
