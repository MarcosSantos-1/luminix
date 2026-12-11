import { describe, expect, it } from 'vitest'
import {
  mediaObjectKey,
  readImage,
  readWebpDimensions,
} from '../src/modules/clinics/media-storage.js'

describe('clinic media storage', () => {
  it('uses tenant-first immutable object keys', () => {
    expect(
      mediaObjectKey(
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
        'professional_photo',
        '33333333-3333-4333-8333-333333333333',
        'small',
      ),
    ).toBe(
      '11111111-1111-4111-8111-111111111111/team/33333333-3333-4333-8333-333333333333/22222222-2222-4222-8222-222222222222/small-128.webp',
    )
  })

  it('reads dimensions from a VP8X WebP header', () => {
    const header = Buffer.alloc(30)
    header.write('RIFF', 0, 'ascii')
    header.write('WEBP', 8, 'ascii')
    header.write('VP8X', 12, 'ascii')
    header.writeUIntLE(511, 24, 3)
    header.writeUIntLE(511, 27, 3)
    expect(readWebpDimensions(header)).toEqual({ width: 512, height: 512 })
    header.write('NOPE', 8, 'ascii')
    expect(readWebpDimensions(header)).toBeNull()
  })
})

describe('iPhone uploads', () => {
  it('reads PNG and JPEG sizes from the bytes and refuses anything else', () => {
    const png = Buffer.alloc(24)
    Buffer.from('89504e470d0a1a0a', 'hex').copy(png)
    png.write('IHDR', 12, 'ascii')
    png.writeUInt32BE(128, 16)
    png.writeUInt32BE(64, 20)
    expect(readImage(png)).toEqual({ type: 'image/png', width: 128, height: 64 })
    // SOI, an APP0 segment to skip, then the baseline frame header (height before width).
    const jpeg = Buffer.from('ffd8ffe000040000ffc0000b08004000800101', 'hex')
    expect(readImage(jpeg)).toEqual({ type: 'image/jpeg', width: 128, height: 64 })
    expect(readImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
  })
})
