'use client'
/**
 * The HUD menu: a centred modal (a bottom sheet on narrow screens) with a title, a close ✕, a dimmed backdrop,
 * a focus trap and Esc. Four tabs: Story · Me · Sound & voice · Comfort & language, plus Help and a footer
 * with Sign out. Opened from the Actions bar's Menu button (useHudUi.menuOpen / data-hud-menu-btn).
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { useGame } from '@/lib/store'
import { signOut } from '@/lib/signout'
import { sfx } from '@/lib/audio/sfx'
import { burst } from '@/components/ui/burst'
import { Kbd } from '@/components/ui/Field'
import { useT } from '@/lib/i18n/client'
import type { DictKey } from '@/lib/i18n/dict'
import { replayStoryOpening } from '../story'
import { useHudUi, openPhotoMode, replayGuide } from '../hudUi'
import { usePhoneLandscape, useTouch } from '../../mobile/media'
import { enterLandscape, fullscreenSupported, isFullscreen } from '../../mobile/fullscreen'
import { CompanionMenuItem } from '../../companion'
import { KeyHints } from '../../coach/KeyHints'
import { replayCoachMarks } from '../../coach/store'
import { Row, Group } from './parts'
import { SoundVoiceTab, ComfortTab } from './settings'

const tapKey = (k: string) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: k })), 60) }
const EMOTES = [
  { k: '1', e: '👋', label: 'hud.menu.emote.wave' }, { k: '2', e: '😂', label: 'hud.menu.emote.laugh' }, { k: '3', e: '❤️', label: 'hud.menu.emote.love' },
  { k: '4', e: '🎉', label: 'hud.menu.emote.party' }, { k: '5', e: '😮', label: 'hud.menu.emote.wow' }, { k: '6', e: '🤔', label: 'hud.menu.emote.hmm' }, { k: 'z', e: '💃', label: 'hud.menu.emote.dance' },
] as const satisfies readonly { k: string; e: string; label: DictKey }[]

type Tab = 'story' | 'me' | 'sound' | 'comfort' | 'help'
const TABS: { id: Tab; icon: string; label: DictKey }[] = [
  { id: 'story', icon: '📖', label: 'hud.menu.story' },
  { id: 'me', icon: '🎭', label: 'hud.menu.me' },
  { id: 'sound', icon: '🔔', label: 'hud.menu.tab.sound' },
  { id: 'comfort', icon: '🌐', label: 'hud.menu.tab.comfort' },
  { id: 'help', icon: '❄️', label: 'hud.menu.help' },
]
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])'

export function GameMenu() {
  const open = useHudUi((s) => s.menuOpen)
  const room = useGame((s) => s.room)
  if (!open || !room) return null
  // portalled: the Actions bar is transformed, which would make a fixed overlay relative to it
  return createPortal(<MenuModal />, document.body)
}

function MenuModal() {
  const t = useT()
  const router = useRouter()
  const setMenu = useHudUi((s) => s.setMenu)
  const room = useGame((s) => s.room)!
  const phone = usePhoneLandscape()
  const touch = useTouch()
  const box = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Tab>('story')
  const [controls, setControls] = useState(false)

  useEffect(() => {
    // Safari/Firefox-mac don't focus a button on click, so activeElement can be <body>: fall back to the Menu button itself
    const ae = document.activeElement as HTMLElement | null
    const returnTo = ae && ae !== document.body ? ae : document.querySelector<HTMLElement>('[data-hud-menu-btn]')
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setMenu(false); return }
      if (e.key !== 'Tab' || !box.current) return
      const els = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null)
      if (!els.length) return
      const first = els[0]!, last = els[els.length - 1]!
      if (!box.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); return }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', key, true)
    box.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('keydown', key, true)
      // hand focus back to the Menu button — unless the menu closed to open a panel/dialog that now owns focus
      if (useGame.getState().panel || document.querySelector('[role="dialog"]:not(.hud-gmenu), [aria-modal="true"]:not(.hud-gmenu)')) return
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true })
      else document.querySelector<HTMLElement>('[data-hud-menu-btn]')?.focus({ preventScroll: true })
    }
  }, [setMenu])
  // a station / story panel opening closes the menu
  useEffect(() => useGame.subscribe((s, p) => { if (s.panel && !p.panel) setMenu(false) }), [setMenu])

  const go = (fn: () => void) => () => { setMenu(false); fn() }
  const panel = (p: Parameters<ReturnType<typeof useGame.getState>['setPanel']>[0]) => go(() => { sfx.play('open'); useGame.getState().setPanel(p) })
  const role = room.way.roles.find((r) => r.id === room.you.roleId)
  const fsOk = phone && fullscreenSupported() && !isFullscreen()
  const kbd = (k: string) => (touch ? null : <Kbd>{k}</Kbd>)
  const onTabKey = (e: React.KeyboardEvent) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
    const i = TABS.findIndex((x) => x.id === tab)
    const n = e.key === 'Home' ? TABS[0]! : e.key === 'End' ? TABS[TABS.length - 1]! : TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!
    setTab(n.id); e.preventDefault()
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`#hudmenu-tab-${n.id}`)?.focus())
  }

  return (
    <div className="hud-menu-veil pointer-events-auto" onPointerDown={(e) => { if (e.target === e.currentTarget) setMenu(false) }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t('hud.bar.menu')} className="hud-gmenu frame animate-pop">
        <header className="hud-menu-head">
          <h2 className="font-display text-2xl leading-none">{t('hud.bar.menu')}</h2>
          <button type="button" onClick={() => { sfx.play('close', { volume: 0.5 }); setMenu(false) }} aria-label={t('hud.menu.close')} className="hud-menu-x">✕</button>
        </header>
        <div role="tablist" aria-label={t('hud.bar.menu')} className="hud-menu-tabs" onKeyDown={onTabKey}>
          {TABS.map((x) => (
            <button key={x.id} type="button" role="tab" id={`hudmenu-tab-${x.id}`} aria-selected={tab === x.id} aria-controls="hudmenu-panel" tabIndex={tab === x.id ? 0 : -1}
              onClick={() => { setTab(x.id); sfx.play('tick', { volume: 0.5 }) }}>
              <span aria-hidden>{x.icon}</span><span>{t(x.label)}</span>
            </button>
          ))}
        </div>
        <div role="tabpanel" id="hudmenu-panel" aria-labelledby={`hudmenu-tab-${tab}`} className="hud-menu-body scroll-thin">
          {tab === 'story' && (
            <Group>
              <Row icon="📖" label={t('hud.menu.storybook')} onClick={panel({ kind: 'book' })} />
              <Row icon="📌" label={t('hud.menu.clueBoard')} onClick={panel({ kind: 'clues' })}>
                {room.clues.length > 0 && <span className="rounded-full bg-[var(--wax)] px-2 py-0.5 text-sm font-bold text-[var(--wax-text)] tabular-nums">{room.clues.length}</span>}
              </Row>
              <Row icon="🎄" label={t('hud.menu.keepsakes')} onClick={panel({ kind: 'keepsakes' })} />
              <Row icon="🎭" label={t('hud.menu.whosWho')} onClick={panel({ kind: 'book' })} />
              <Row icon="✦" label={t('hud.menu.replayIntro')} onClick={go(() => replayStoryOpening())} />
            </Group>
          )}
          {tab === 'me' && (
            <>
              <Group>
                <Row icon={role?.emoji ?? '🎭'} label={role ? t('hud.menu.roleNamed', { name: role.name }) : t('hud.menu.roles')} hint={role?.ability} onClick={panel({ kind: 'roles' })} />
              </Group>
              <Group title={t('hud.menu.emotes')}>
                <div role="group" aria-label={t('hud.menu.emotes')} className="hud-emotes">
                  {EMOTES.map((m) => (
                    <button key={m.k} type="button" onClick={(e) => { tapKey(m.k); sfx.play('pop', { volume: 0.5 }); burst(e.currentTarget, { glyphs: [m.e, '✦'], count: 5, spread: 26, size: 14 }) }}
                      aria-label={t('hud.menu.emoteAria', { label: t(m.label), k: m.k.toUpperCase() })}>
                      <span aria-hidden className="text-2xl leading-none">{m.e}</span>
                      <span className="text-[13px] font-bold">{t(m.label)}</span>
                    </button>
                  ))}
                </div>
              </Group>
              <Group>
                <Row icon="📷" label={t('hud.menu.photo')} onClick={go(() => openPhotoMode())}>{kbd('P')}</Row>
                <Row icon="🧭" label={t('hud.menu.map')} onClick={go(() => { useHudUi.getState().setTodayTab('map'); if (phone) window.dispatchEvent(new CustomEvent('fb:map-sheet')) })}>{kbd('M')}</Row>
                {fsOk && <Row icon="⛶" label={t('hud.menu.fullscreen')} onClick={go(() => enterLandscape())} />}
              </Group>
            </>
          )}
          {tab === 'sound' && <SoundVoiceTab />}
          {tab === 'comfort' && <ComfortTab />}
          {tab === 'help' && (
            <Group>
              <Row icon="❄️" label={t('hud.menu.howToPlay')} onClick={panel({ kind: 'help' })} />
              <Row icon={touch ? '🕹️' : '⌨️'} label={t('hud.menu.controls')} onClick={() => setControls((c) => !c)}>
                <span aria-hidden className="text-sm opacity-70">{controls ? '▴' : '▾'}</span>
              </Row>
              {controls && <div className="px-3 pb-1 text-sm"><KeyHints touch={touch} /></div>}
              <Row icon="👆" label={t('hud.menu.replayControls')} onClick={go(() => replayCoachMarks())} />
              <Row icon="🕯️" label={t('hud.menu.replayWick')} onClick={go(() => replayGuide())} />
              <CompanionMenuItem />
            </Group>
          )}
        </div>
        <footer className="hud-menu-foot">
          <button type="button" onClick={() => { sfx.play('close'); setMenu(false); void signOut(router) }} className="hud-menu-signout">
            <span aria-hidden>🚪</span> {t('hud.menu.signOut')}
          </button>
        </footer>
      </div>
    </div>
  )
}

