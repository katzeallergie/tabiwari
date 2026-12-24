import type { CSSProperties } from 'react'
import { SPRITE_FRAMES, type KotSprite } from '@shared/kot'
import type { PropKind } from '@/lib/kotChoreo'
import { spriteUrl } from './KotSprite'

/**
 * コットに付ける小物（サンタ帽・スーツケース・雪・お城など）の絵。すべて SVG / CSS で、素材画像は使わない。
 * 外形は猫の絵（淡い茶の輪郭線）に合わせて、少し太めの線と、やわらかい色にそろえる。
 */
const LINE = '#B98F6A'
const INK = '#17201D'

export function PropArt({ kind, sprite, frame = 0 }: { kind: PropKind; sprite: KotSprite; frame?: number }) {
  switch (kind) {
    case 'santaHat':
      return (
        <svg viewBox="0 0 64 56" aria-hidden>
          <path d="M7 47 C8 24 22 9 40 8 C50 8 57 15 58 26 C52 22 45 24 43 30 C41 36 50 42 61 47 Z" fill="#D8403F" stroke="#9E2B2D" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M16 36 C20 24 27 16 36 12" stroke="#EE6A63" strokeWidth="3" strokeLinecap="round" fill="none" opacity=".7" />
          <rect x="3" y="39" width="60" height="13" rx="6.5" fill="#FFFDF7" stroke="#E4D6C2" strokeWidth="1.6" />
          <circle cx="57" cy="28" r="6.4" fill="#FFFDF7" stroke="#E4D6C2" strokeWidth="1.6" />
        </svg>
      )
    case 'gift':
      return (
        <svg viewBox="0 0 40 38" aria-hidden>
          <rect x="3" y="14" width="34" height="22" rx="3" fill="#D8403F" stroke="#9E2B2D" strokeWidth="1.6" />
          <rect x="1.5" y="9" width="37" height="8" rx="2.5" fill="#E85A52" stroke="#9E2B2D" strokeWidth="1.6" />
          <rect x="17" y="9" width="6" height="27" fill="#3E9B6B" />
          <path d="M20 9 C14 0 7 2 9 6 C10 9 16 9 20 9 C24 9 30 9 31 6 C33 2 26 0 20 9Z" fill="#3E9B6B" stroke="#2A7350" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      )
    case 'snowCap':
      return (
        <svg viewBox="0 0 44 24" aria-hidden>
          <path d="M3 21 C1 12 8 7 14 9 C17 3 27 3 30 9 C37 6 44 12 41 21 C36 18 33 22 28 20 C24 23 19 23 15 20 C10 22 6 19 3 21Z" fill="#FFFFFF" stroke="#9CC9DF" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M12 12 C15 9 18 9 20 10" stroke="#CFE8F4" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'mound':
      return (
        <svg viewBox="0 0 90 28" aria-hidden>
          <path d="M2 27 C4 18 14 14 24 15 C30 7 46 6 54 13 C62 10 76 13 79 20 C84 21 88 24 88 27 Z" fill="#FFFFFF" stroke="#9CC9DF" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M16 23 C22 20 28 21 31 24" stroke="#CFE8F4" strokeWidth="2.2" strokeLinecap="round" fill="none" />
          <path d="M52 20 C58 17 66 18 70 22" stroke="#CFE8F4" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'fuzz': {
      // 毛が逆立つ輪郭: 外へ尖った房が一周する
      const n = 22
      const pts: string[] = []
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * Math.PI * 2
        const r = i % 2 === 0 ? 49 : 38 + ((i * 7) % 5)
        pts.push(`${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`)
      }
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <polygon points={pts.join(' ')} fill="#FBEBD6" fillOpacity=".75" stroke={LINE} strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
      )
    }
    case 'bang':
      return (
        <svg viewBox="0 0 24 40" aria-hidden>
          <path d="M7 3 C7 1 17 1 17 3 L15 25 C15 27 9 27 9 25 Z" fill="#F5C842" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="12" cy="34" r="4" fill="#F5C842" stroke={INK} strokeWidth="2" />
        </svg>
      )
    case 'snack':
      return (
        <svg viewBox="0 0 44 26" aria-hidden>
          <path d="M5 13 C9 4 22 3 30 9 L40 3 C41 8 41 18 40 23 L30 17 C22 23 9 22 5 13Z" fill="#E5B46E" stroke="#A87634" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="12" cy="11" r="1.7" fill="#A87634" />
          <path d="M19 8 C21 11 21 15 19 18 M25 10 C26 12 26 14 25 16" stroke="#C48E4C" strokeWidth="1.5" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'suitcase':
      return (
        <svg viewBox="0 0 100 34" aria-hidden>
          <path d="M38 8 L38 3.5 C38 2 40 1 42 1 L58 1 C60 1 62 2 62 3.5 L62 8" stroke="#0A3F34" strokeWidth="3.4" fill="none" strokeLinecap="round" />
          <rect x="3" y="7" width="94" height="22" rx="7" fill="#1E8068" stroke="#0A3F34" strokeWidth="2" />
          <rect x="3" y="7" width="94" height="7" rx="3.5" fill="#2A9A80" opacity=".7" />
          <rect x="22" y="7" width="5" height="22" fill="#F5C842" opacity=".9" />
          <rect x="73" y="7" width="5" height="22" fill="#F5C842" opacity=".9" />
          <circle cx="50" cy="19" r="5" fill="#F5C842" stroke="#0A3F34" strokeWidth="1.6" />
          <circle cx="16" cy="31" r="3" fill="#2C3A36" />
          <circle cx="84" cy="31" r="3" fill="#2C3A36" />
        </svg>
      )
    case 'passport':
      return (
        <svg viewBox="0 0 34 44" aria-hidden>
          <rect x="2" y="2" width="30" height="40" rx="3.5" fill="#173F63" stroke="#0C2540" strokeWidth="1.8" />
          <circle cx="17" cy="16" r="7" fill="none" stroke="#F5C842" strokeWidth="2" />
          <path d="M11 16h12M17 9c3 3 3 11 0 14M17 9c-3 3-3 11 0 14" stroke="#F5C842" strokeWidth="1.3" fill="none" />
          <rect x="9" y="29" width="16" height="2.6" rx="1.3" fill="#F5C842" />
          <rect x="12" y="34" width="10" height="2.2" rx="1.1" fill="#F5C842" opacity=".7" />
        </svg>
      )
    case 'stamp':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <circle cx="20" cy="20" r="17" fill="none" stroke="#E0453B" strokeWidth="2.6" />
          <circle cx="20" cy="20" r="13" fill="none" stroke="#E0453B" strokeWidth="1.2" />
          <path d="M9 22 L30 14 L31 17 L22 21 L25 29 L22.5 30 L18 23 L11 26 Z" fill="#E0453B" />
        </svg>
      )
    case 'sunset':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <defs>
            <radialGradient id="kot-sunset" cx="50%" cy="55%" r="50%">
              <stop offset="0" stopColor="#FFE9A0" stopOpacity="1" />
              <stop offset=".45" stopColor="#FFC98A" stopOpacity=".85" />
              <stop offset="1" stopColor="#F4A5A0" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r="50" fill="url(#kot-sunset)" />
        </svg>
      )
    case 'castle':
      return (
        <svg viewBox="0 0 100 92" aria-hidden>
          <g fill="#0F5A4B" opacity=".7">
            {/* 左右の塔 */}
            <path d="M6 92 V42 H9 V38 H13 V42 H16 V38 H20 V42 H23 V92 Z" />
            <path d="M5 38 L14.5 16 L24 38 Z" />
            <path d="M77 92 V42 H80 V38 H84 V42 H87 V38 H91 V42 H94 V92 Z" />
            <path d="M76 38 L85.5 16 L95 38 Z" />
            {/* 中央の本丸 */}
            <path d="M26 92 V52 H30 V47 H35 V52 H39 V47 H44 V52 H48 V47 H53 V52 H57 V47 H62 V52 H66 V47 H70 V52 H74 V92 Z" />
            <path d="M38 48 V30 H42 V26 H46 V30 H50 V26 H54 V30 H58 V48 Z" />
            <path d="M37 27 L48 8 L59 27 Z" />
          </g>
          {/* 旗 */}
          <path d="M48 8 V0 L58 3 L48 6" fill="#E0453B" />
          <g fill="#FFE9A0">
            <path d="M12 54 q2.5 -4 5 0 v8 h-5 Z" />
            <path d="M83 54 q2.5 -4 5 0 v8 h-5 Z" />
            <path d="M45 36 q3 -5 6 0 v7 h-6 Z" />
            <path d="M33 64 q2 -3 4 0 v5 h-4 Z" />
            <path d="M63 64 q2 -3 4 0 v5 h-4 Z" />
          </g>
          <path d="M43 92 V76 q7 -10 14 0 V92 Z" fill="#FFE9A0" opacity=".95" />
        </svg>
      )
    case 'aura':
    case 'shine': {
      const n = SPRITE_FRAMES[sprite]
      const pos = n > 1 ? `${(frame / (n - 1)) * 100}% 0` : '0 0'
      const url = `url(${spriteUrl(sprite)})`
      const base: CSSProperties = { display: 'block', width: '100%', height: '100%' }
      if (kind === 'aura') {
        return (
          <span
            style={{
              ...base,
              backgroundImage: url,
              backgroundRepeat: 'no-repeat',
              backgroundSize: `${n * 100}% 100%`,
              backgroundPosition: pos,
              filter: 'sepia(1) saturate(7) hue-rotate(-12deg) brightness(1.35) blur(4px)',
            }}
          />
        )
      }
      // 猫の形だけに金色の光の帯を流す（猫のコマをマスクにする）
      return (
        <span
          style={{
            ...base,
            WebkitMaskImage: url,
            maskImage: url,
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            WebkitMaskSize: `${n * 100}% 100%`,
            maskSize: `${n * 100}% 100%`,
            WebkitMaskPosition: pos,
            maskPosition: pos,
            backgroundImage: 'linear-gradient(105deg, rgba(255,240,170,0) 38%, rgba(255,246,196,.95) 50%, rgba(255,240,170,0) 62%)',
            backgroundSize: '320% 100%',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: '100% 0',
          }}
        />
      )
    }
  }
}
