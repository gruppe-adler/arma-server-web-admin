var zlib = require('zlib')

// Zip file without compression, entries map file names to contents, names ending in / are folders
module.exports = function createZip (entries) {
  var local = []
  var central = []
  var offset = 0

  Object.keys(entries).forEach(function (name) {
    var data = Buffer.from(name.endsWith('/') ? '' : entries[name])
    var fileName = Buffer.from(name)
    var crc = zlib.crc32(data)

    var header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(fileName.length, 26)
    local.push(header, fileName, data)

    var record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50, 0)
    record.writeUInt16LE(20, 4)
    record.writeUInt16LE(20, 6)
    record.writeUInt32LE(crc, 16)
    record.writeUInt32LE(data.length, 20)
    record.writeUInt32LE(data.length, 24)
    record.writeUInt16LE(fileName.length, 28)
    record.writeUInt32LE(offset, 42)
    central.push(record, fileName)

    offset += header.length + fileName.length + data.length
  })

  var centralDirectory = Buffer.concat(central)
  var end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(centralDirectory.length, 12)
  end.writeUInt32LE(offset, 16)

  return Buffer.concat(local.concat([centralDirectory, end]))
}
