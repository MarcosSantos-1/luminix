import Image from 'next/image'

export function Brand({
  variant = 'default',
  preload = true,
}: {
  variant?: 'default' | 'white'
  /** Off for logos below the fold. */
  preload?: boolean
}) {
  return (
    <div className="brand">
      <Image
        src={variant === 'white' ? '/brand/logo-letter.png' : '/brand/logo-letter-default.png'}
        width={2170}
        height={725}
        alt="Luminix"
        // Never drawn wider than this: without it the browser downloads the 3840px version.
        sizes="142px"
        priority={preload}
      />
    </div>
  )
}
