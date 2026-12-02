var $ = require('jquery')
var _ = require('underscore')
var Marionette = require('marionette')
var BootstrapModal = require('backbone.bootstrap-modal')

var A3SyncListView = require('app/views/mods/a3sync/list')
var DownloadFormView = require('app/views/mods/download/form')
var ListView = require('app/views/mods/list')
var SearchFormView = require('app/views/mods/search/form')
var UploadFormView = require('app/views/mods/upload/form')
var tpl = require('tpl/mods/index.html')

var template = _.template(tpl)

module.exports = Marionette.LayoutView.extend({
  template: template,
  templateHelpers: function () {
    return {
      filterValue: this.filterValue,
      workshop: !!this.options.settings && this.options.settings.get('workshop')
    }
  },

  regions: {
    a3syncView: '#a3sync',
    listView: '#list'
  },

  events: {
    'click #download': 'download',
    'click #refresh': 'refresh',
    'click #search': 'search',
    'click #upload': 'upload',
    'keyup #filterMods': 'updateFilter'
  },

  initialize: function () {
    this.filterValue = ''
    this.modsListView = new ListView({ collection: this.options.mods, filterValue: this.filterValue })

    if (this.options.a3sync) {
      this.a3syncListView = new A3SyncListView({ collection: this.options.a3sync })
    }

    if (this.options.settings) {
      this.listenTo(this.options.settings, 'change:workshop', function (settings, workshop) {
        this.$('.workshop-actions').toggle(!!workshop)
      })
    }
  },

  updateFilter: function (event) {
    this.filterValue = event.target.value
    this.modsListView.filterValue = this.filterValue
    this.modsListView.render()
  },

  onRender: function () {
    this.listView.show(this.modsListView)
    if (this.a3syncListView) {
      this.a3syncView.show(this.a3syncListView)
    }
  },

  download: function (event) {
    event.preventDefault()
    var view = new DownloadFormView({ mods: this.options.mods })
    var modal = new BootstrapModal({
      content: view,
      animate: true,
      cancelText: 'Close',
      okText: 'Download'
    })
    view.modal = modal
    modal.open()
  },

  refresh: function (event) {
    event.preventDefault()
    $.ajax({
      url: '/api/mods/refresh',
      type: 'POST',
      success: function (resp) {

      },
      error: function (resp) {

      }
    })
  },

  upload: function (event) {
    event.preventDefault()
    var view = new UploadFormView({ settings: this.options.settings })
    var modal = new BootstrapModal({
      title: 'Upload mod',
      content: view,
      animate: true,
      cancelText: 'Close',
      okText: 'Upload'
    })
    view.modal = modal
    modal.open()
  },

  search: function (event) {
    event.preventDefault()
    var view = new SearchFormView({ mods: this.options.mods })
    var modal = new BootstrapModal({
      content: view,
      animate: true,
      cancelText: 'Close',
      okText: 'Search'
    })
    view.modal = modal
    modal.open()
    modal.$el.find('.modal-dialog').addClass('modal-lg')
  }
})
