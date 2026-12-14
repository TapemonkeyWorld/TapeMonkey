import { useCallback, useEffect, useRef, useState } from 'react'
import type { View } from '../../shared/model'
import type { Frame, Input } from '../../shared/battle-types'
import { restoreSession } from './session'
import { CueWindow } from './cues'
import { gameUrl } from '../../shared/game-path'
export const guestOnly = import.meta.env?.VITE_GUEST_ONLY === '1'
const key = 'signal-realm.guest'
async function post(url: string, token: string, params: unknown) {
  const res = await fetch(gameUrl('api/' + url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15000),
  })
  const value = await res.json().catch(() => ({ error: '网络异常 / Network unavailable' }))
  if (!res.ok || value.error)
    throw Object.assign(Error(value.error || 'Request failed'), {
      expired: res.status === 401 && value.reason === 'session',
    })
  return value
}
export function useGame() {
  const [broadcast, watchFrame] = useState<Frame | null>(null)
  const [data, setData] = useState<View | null>(null),
    [frame, setFrame] = useState<Frame | null>(null)
  const [token, setToken] = useState(''),
    [online, setOnline] = useState(false),
    [error, setError] = useState('')
  const socket = useRef<WebSocket | null>(null),
    generation = useRef(0),
    version = useRef(0)
  const logout = useCallback(() => {
    generation.current++
    version.current = 0
    socket.current?.close()
    setOnline(false)
    setToken('')
    setData(null)
    setFrame(null)
    setError('')
  }, [])
  const apply = useCallback((v: View, seq: number) => {
    if (seq >= version.current) {
      version.current = seq
      setData(v)
    }
  }, [])
  const login = useCallback(
    async (bearer?: string) => {
      const run = ++generation.current
      setError('')
      try {
        let t = bearer || localStorage.getItem(key) || ''
        let saved = await restoreSession(
          t,
          !!bearer,
          (key) => post('view', key, {}),
          () =>
            window.confirm(
              document.documentElement.lang === 'en'
                ? 'Guest session expired or profile unavailable. Replace the saved login with a new guest?'
                : '访客登录已过期或当前服务器找不到存档。用新访客替换本机登录记录？',
            ),
        )
        if (!saved) {
          const created = await post('guest', '', {})
          t = created.token
          saved = created
          localStorage.setItem(key, t)
        }
        if (generation.current !== run) return
        version.current = 0
        setFrame(null)
        apply(saved.data, saved.version)
        setToken(t)
      } catch (e) {
        if (run === generation.current) setError((e as Error).message)
        throw e
      }
    },
    [apply],
  )
  useEffect(() => {
    if (!token) return
    let stopped = false,
      timer = 0,
      attempt = 0
    function connect() {
      const play = new CueWindow(),
        spectate = new CueWindow()
      const ws = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + gameUrl('ws'),
      )
      socket.current = ws
      ws.onopen = () => ws.send(JSON.stringify({ token }))
      ws.onmessage = (ev) => {
        if (stopped || ws !== socket.current) return
        const msg = JSON.parse(ev.data)
        if (msg.frame) setFrame(play.push(msg.frame))
        if ('broadcast' in msg) watchFrame(msg.broadcast && spectate.push(msg.broadcast))
        if (msg.data) {
          apply(msg.data, msg.version)
          setOnline(true)
          setError('')
          attempt = 0
        }
        if (msg.error) setError(msg.error)
      }
      ws.onclose = (e) => {
        if (stopped) return
        setOnline(false)
        if (e.code === 4001 || e.code === 4009) {
          setError(e.reason)
          return
        }
        setError('重连中 · Reconnecting')
        timer = window.setTimeout(connect, Math.min(10000, 500 * 2 ** attempt++))
      }
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      socket.current?.close()
    }
  }, [token, apply])
  const act = useCallback(
    async (type: string, params: Record<string, unknown> = {}) => {
      const run = generation.current
      const r = await post('action', token, { type, params, requestId: crypto.randomUUID() })
      if (generation.current === run) apply(r.data, r.version)
      return r.result
    },
    [token, apply],
  )
  const send = useCallback((input: Input) => {
    const ws = socket.current
    if (ws?.readyState === 1 && ws.bufferedAmount < 32768) ws.send(JSON.stringify(input))
  }, [])
  const watch = useCallback((id: string) => {
    watchFrame(null)
    if (socket.current?.readyState === 1) socket.current.send(JSON.stringify({ watch: id }))
  }, [])
  return { data, frame, login, logout, token, act, send, online, error, broadcast, watch }
}
