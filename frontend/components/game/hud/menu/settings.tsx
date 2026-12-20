'use client'
/** The two settings tabs of the game menu. Every control is a Row (icon + label left, control right). */
import { useEffect, useState } from 'react'
import { music } from '@/lib/audio/music'
import { sfx } from '@/lib/audio/sfx'
import { useMusicState } from '@/lib/audio/useMusic'
import { loadPrefs, setVoiceVolume } from '@/lib/audio/context'
import { useVoice } from '@/lib/voice/store'
import { setDevice, setMode, setWhisper, refreshDevices } from '@/lib/voice/client'
import { VoiceLayer } from '../../voice/VoiceLayer'
import { Select, Kbd } from '@/components/ui/Field'
import { useChatTrPrefs, useShowOriginal } from '@/lib/chatTranslate'
import { GFX_MODES, useGfxMode } from '@/components/world2d/gfx'
import { useT, useLang } from '@/lib/i18n/client'
import { LANG_NAME, LANGS, type Lang } from '@/lib/i18n/lang'
import { richT } from '@/lib/i18n/rich'
import { Row, Group, Toggle, Slider, Segmented } from './parts'

export function SoundVoiceTab() {
  const t = useT()
  const { muted, volume, ambience, quiet } = useMusicState()
  const [fx, setFx] = useState(() => Math.round(sfx.getVolume() * 100))
  const [vo, setVo] = useState(() => Math.round(loadPrefs().voice * 100))
  const unmute = (v: number) => { if (muted && v > 0) music.mute(false) }
  const mode = useVoice((s) => s.mode)
  const deviceId = useVoice((s) => s.deviceId)
  const devices = useVoice((s) => s.devices)
  useEffect(() => { void refreshDevices() }, [])
  return (
    <>
      <Group title={t('hud.menu.tab.sound')}>
        <Slider icon="🎻" label={t('hud.menu.vol.music')} value={Math.round(volume * 100)} onChange={(p) => { music.setVolume(p / 100); unmute(p) }} />
        <Slider icon="🌬️" label={t('hud.menu.vol.ambience')} value={Math.round(ambience * 100)} onChange={(p) => { music.setAmbience(p / 100); unmute(p) }} />
        <Slider icon="🔔" label={t('hud.menu.vol.effects')} value={fx} onChange={(p) => { sfx.setVolume(p / 100); setFx(p); unmute(p); sfx.play('tick', { volume: 0.8 }) }} />
        <Slider icon="🗣️" label={t('hud.menu.vol.voices')} value={vo} onChange={(p) => { setVoiceVolume(p / 100); setVo(p) }} />
        <Row icon="🤫" label={t('hud.menu.quiet')}><Toggle on={quiet} label={t('hud.menu.quiet')} onChange={(v) => music.setQuiet(v)} /></Row>
        <Row icon={muted ? '🔔' : '❄'} label={t('hud.menu.hush')}><Toggle on={muted} label={t('hud.menu.hush')} onChange={() => { sfx.unlock(); music.resume(); music.mute(!muted) }} /></Row>
      </Group>
      <Group title={t('voice.call.title').replace(/^[^\p{L}\p{N}]+/u, '')}>
        <VoiceLayer />
        <Row icon="🎤" label={t('voice.set.mic')} htmlFor="hudmenu-mic">
          <Select id="hudmenu-mic" value={deviceId} onChange={(e) => { setDevice(e.target.value); sfx.play('tick', { volume: 0.5 }) }} onFocus={() => void refreshDevices()} className="min-h-11 max-w-[11rem] min-w-0 flex-1 text-sm">
            <option value="">{t('voice.set.default')}</option>
            {devices.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || t('voice.set.micN', { n: i + 1 })}</option>)}
          </Select>
        </Row>
        <div className="px-3">
          <Segmented label={t('voice.set.howTalk')} value={mode} onChange={setMode} options={[{ id: 'open', label: t('voice.set.open') }, { id: 'ptt', label: t('voice.set.ptt') }]} />
          {mode === 'ptt' && <p className="mt-1 text-sm opacity-80">{richT(t, 'voice.set.pttNote', { key: <Kbd>V</Kbd> })}</p>}
        </div>
      </Group>
    </>
  )
}

const KEYS = { motion: 'fb.comfort.motion', text: 'fb.comfort.text', contrast: 'fb.comfort.contrast' } as const
function useHtmlFlag(attr: 'motion' | 'text' | 'contrast', val: string, key: string): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(false)
  useEffect(() => { setOn(document.documentElement.dataset[attr] === val) }, [attr, val])
  const set = (v: boolean) => {
    setOn(v)
    try { localStorage.setItem(key, v ? '1' : '0') } catch { /* private mode */ }
    if (v) document.documentElement.dataset[attr] = val; else delete document.documentElement.dataset[attr]
  }
  return [on, set]
}

export function ComfortTab() {
  const t = useT()
  const { lang, setLang } = useLang()
  const [motion, setMotion] = useHtmlFlag('motion', 'reduce', KEYS.motion)
  const [big, setBig] = useHtmlFlag('text', 'lg', KEYS.text)
  const [hc, setHc] = useHtmlFlag('contrast', 'high', KEYS.contrast)
  const showOrig = useShowOriginal()
  const setShowOrig = useChatTrPrefs((s) => s.setShowOriginal)
  const whisper = useVoice((s) => s.whisper)
  const [gfx, setGfx] = useGfxMode()
  return (
    <>
      <Group title={t('hud.menu.tab.comfort')}>
        <Row icon="🕯️" label={t('hud.menu.reduceMotion')}><Toggle on={motion} label={t('hud.menu.reduceMotion')} onChange={setMotion} /></Row>
        <Row icon="🔍" label={t('hud.menu.largerText')}><Toggle on={big} label={t('hud.menu.largerText')} onChange={setBig} /></Row>
        <Row icon="◐" label={t('hud.menu.highContrast')} hint={t('hud.menu.highContrastHint')}><Toggle on={hc} label={t('hud.menu.highContrast')} onChange={setHc} /></Row>
        <Row icon="🌐" label={t('hud.menu.showOriginal')} hint={t('hud.menu.showOriginalHint')}><Toggle on={showOrig} label={t('hud.menu.showOriginal')} onChange={setShowOrig} /></Row>
        <Row icon="🤫" label={t('voice.set.whisper')} hint={t('hud.menu.whisperHint')}><Toggle on={whisper} label={t('voice.set.whisper')} onChange={setWhisper} /></Row>
      </Group>
      <Group title={t('lang.label')}>
        <div className="px-3">
          <Segmented<Lang> label={t('lang.choose')} value={lang} onChange={(l) => { sfx.play('chime'); void setLang(l) }}
            options={LANGS.map((l) => ({ id: l, label: LANG_NAME[l] }))} />
        </div>
      </Group>
      <Group title={t('hud.menu.graphics')}>
        <div className="px-3">
          <Segmented label={t('hud.menu.graphics')} value={gfx} onChange={setGfx} options={GFX_MODES.map((m) => ({ id: m, label: t(`hud.menu.gfx.${m}` as const) }))} />
          <p className="mt-1 text-sm opacity-80">{t(`hud.menu.gfxHint.${gfx}` as const)}</p>
        </div>
      </Group>
    </>
  )
}
