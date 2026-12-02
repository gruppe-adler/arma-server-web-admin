var $ = require('jquery')
var _ = require('underscore')
var Marionette = require('marionette')
var Ladda = require('ladda')
var sweetAlert = require('sweet-alert')

var notifications = require('app/notifications')
var tpl = require('tpl/mods/upload/form.html')

function uploadedNotification (result) {
  notifications.show({
    type: 'success',
    title: 'Uploaded ' + result.mods.join(', '),
    message: result.repository
      ? 'Build the ArmA3Sync repository ' + result.repository + ' to publish it'
      : 'Added to ' + result.folder
  })
}

module.exports = Marionette.ItemView.extend({
  template: _.template(tpl),

  events: {
    submit: 'beforeSubmit',
    'change .zip': 'zipSelected',
    'change .directory': 'directorySelected'
  },

  templateHelpers: function () {
    return {
      modFolders: this.options.settings.get('modFolders') || []
    }
  },

  initialize: function () {
    this.bind('ok', this.submit)
    this.bind('shown', this.shown)
  },

  // Either a zip file or a folder is uploaded
  zipSelected: function () {
    this.$('.directory').val('')
  },

  directorySelected: function () {
    this.$('.zip').val('')
  },

  beforeSubmit: function (e) {
    e.preventDefault()
    this.submit()
  },

  shown: function (modal) {
    var $okBtn = modal.$el.find('.btn.ok')
    $okBtn.addClass('ladda-button').attr('data-style', 'expand-left')
    this.laddaBtn = Ladda.create($okBtn.get(0))
  },

  formData: function () {
    var zip = this.$('.zip').get(0).files
    var directory = this.$('.directory').get(0).files
    var data = new FormData()

    // The folder comes first, the server knows it when the files arrive
    data.append('folder', this.$('.folder').val())

    if (zip.length) {
      data.append('files', zip[0], zip[0].name)
    } else if (directory.length) {
      _.each(directory, function (file) {
        // Paths relative to the parent of the selected folder, e.g. @mod/addons/mod.pbo
        data.append('files', file, file.webkitRelativePath || file.name)
      })
    } else {
      return null
    }

    return data
  },

  setBusy: function (busy) {
    if (busy) {
      this.laddaBtn.start()
      this.modal.$el.find('.btn.cancel').addClass('disabled')
    } else {
      this.laddaBtn.stop()
      this.modal.$el.find('.btn').removeClass('disabled')
    }
  },

  submit: function (modal) {
    var self = this

    if (modal) {
      this.modal.preventClose()
    }

    var data = this.formData()
    this.$('.error').text('')
    if (!data) {
      this.$('.error').text('Select a zip file or a mod folder')
      return
    }

    var $progress = this.$('.upload-progress').show()
    var $bar = $progress.find('.progress-bar').css('width', '0%')
    this.setBusy(true)

    $.ajax({
      url: '/api/mods/upload',
      type: 'POST',
      data: data,
      processData: false,
      contentType: false,
      dataType: 'json',
      xhr: function () {
        var xhr = $.ajaxSettings.xhr()
        if (xhr.upload) {
          xhr.upload.addEventListener('progress', function (event) {
            if (event.lengthComputable) {
              $bar.css('width', Math.round(event.loaded / event.total * 100) + '%')
            }
          })
        }
        return xhr
      },
      success: function (result) {
        self.setBusy(false)
        self.modal.close()
        uploadedNotification(result)
      },
      error: function (resp) {
        self.setBusy(false)
        $progress.hide()

        if (resp.status === 409 && resp.responseJSON) {
          self.modal.close()
          return self.confirmReplace(resp.responseJSON)
        }

        self.$('.error').text(resp.responseText || resp.statusText || 'Upload failed')
      }
    })
  },

  // The upload waits on the server, replacing does not upload it again
  confirmReplace: function (result) {
    var url = '/api/mods/upload/' + encodeURIComponent(result.id)

    sweetAlert({
      title: 'Replace ' + result.conflicts.join(', ') + '?',
      text: 'The mod already exists in ' + result.folder + ' and will be replaced by the upload.',
      type: 'warning',
      showCancelButton: true,
      confirmButtonClass: 'btn-danger',
      confirmButtonText: 'Yes, replace it!'
    }, function (isConfirm) {
      $.ajax({
        url: url,
        type: isConfirm ? 'POST' : 'DELETE',
        success: function () {
          if (isConfirm) {
            uploadedNotification(result)
          }
        },
        error: function (resp) {
          notifications.requestError(isConfirm ? 'Replacing ' + result.conflicts.join(', ') + ' failed' : 'Cancelling upload failed', resp)
        }
      })
    })
  }
})
