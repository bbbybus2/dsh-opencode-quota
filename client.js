/**
 * dsh-opencode-quota — browser half.
 *
 * Registers one chip into the Session header's `conversation.session.header.actions`
 * list, right after the mode / subagent / job chips: remaining monthly
 * allowance at a glance, details in a popover. It polls
 * `/opencode-quota/api` once a minute and whenever the tab becomes visible.
 *
 * Kept dependency-free beyond React so the bundle can be hand-written: the
 * module loader supplies `react` from the baseline set.
 */
window.__ModuleLoader__.load({
  id: 'dsh-opencode-quota',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const BUILD = 'b6'
    const API = '/opencode-quota/api'
    const CONSOLE_URL = 'https://opencode.ai/console/'
    const REFRESH_MS = 60 * 1000
    const WINDOWS = ['rolling', 'weekly', 'monthly']
    const WINDOW_LABEL = { rolling: '5 小时窗口', weekly: '本周', monthly: '本月' }

    const TONE = {
      ok: '#22c55e',
      warn: '#f59e0b',
      error: '#ef4444',
      unconfigured: '#94a3b8',
    }

    const T = {
      bg: 'var(--dsw-alias-bg-layer-2, Canvas)',
      border: 'var(--dsw-alias-border-l2, rgba(128,128,128,.28))',
      text: 'var(--dsw-alias-label-primary, CanvasText)',
      muted: 'var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 65%, transparent))',
      faint: 'var(--dsw-alias-label-caption, color-mix(in srgb, currentColor 45%, transparent))',
    }

    function pct(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      const rounded = Math.round(number * 10) / 10
      return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
    }

    function clock(iso) {
      const date = new Date(String(iso ?? ''))
      if (Number.isNaN(date.getTime())) return '—'
      return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    }

    function toneOf(quota) {
      if (quota === undefined) return TONE.unconfigured
      if (quota.state === 'error') return TONE.error
      if (quota.state === 'unconfigured') return TONE.unconfigured
      const used = Number(quota.used && quota.used.monthly)
      if (!Number.isFinite(used)) return TONE.unconfigured
      if (used >= 90) return TONE.error
      if (used >= 70) return TONE.warn
      return TONE.ok
    }

    function usedOf(quota, window) {
      const value = Number(quota?.used?.[window])
      return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0
    }

    const styles = {
      wrap: { position: 'relative', display: 'flex', alignItems: 'center', zIndex: 30 },
      chip: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        height: 24,
        padding: '0 8px',
        borderRadius: 7,
        border: '1px solid transparent',
        background: 'transparent',
        outline: 'none',
        color: 'inherit',
        font: 'inherit',
        fontSize: 12,
        lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        userSelect: 'none',
      },
      chipActive: {
        background: 'var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 8%, transparent))',
        borderColor: T.border,
      },
      dot: { width: 7, height: 7, borderRadius: 999, flex: 'none' },
      label: { fontWeight: 600, letterSpacing: 0.2 },
      track: {
        width: 56,
        height: 4,
        borderRadius: 999,
        overflow: 'hidden',
        background: 'color-mix(in srgb, currentColor 16%, transparent)',
        flex: 'none',
      },
      fill: { display: 'block', height: '100%', borderRadius: 999 },
      value: { opacity: 0.9 },
      alt: { color: T.muted },
      chevron: { color: T.faint, fontSize: 9, lineHeight: 1 },
      popover: {
        position: 'absolute',
        top: 'calc(100% + 6px)',
        right: 0,
        zIndex: 100,
        width: 286,
        padding: '12px 14px',
        borderRadius: 10,
        border: `1px solid ${T.border}`,
        background: T.bg,
        color: T.text,
        boxShadow: '0 10px 30px rgba(0,0,0,.16)',
        fontSize: 12,
        lineHeight: 1.5,
        fontVariantNumeric: 'tabular-nums',
        cursor: 'default',
        textAlign: 'left',
      },
      popHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
      popTitle: { fontWeight: 600, fontSize: 13 },
      popRemain: { fontSize: 20, fontWeight: 650, letterSpacing: -0.2 },
      popBar: {
        height: 5,
        borderRadius: 999,
        overflow: 'hidden',
        background: 'color-mix(in srgb, currentColor 14%, transparent)',
        margin: '8px 0 10px',
      },
      row: {
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 12,
        padding: '3px 0',
        borderTop: '1px solid color-mix(in srgb, currentColor 7%, transparent)',
      },
      rowLabel: { color: T.muted },
      rowValue: { textAlign: 'right' },
      foot: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        marginTop: 10,
        color: T.faint,
      },
      link: { color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2 },
      button: {
        font: 'inherit',
        fontSize: 11,
        lineHeight: '18px',
        color: 'inherit',
        background: 'transparent',
        border: `1px solid ${T.border}`,
        borderRadius: 6,
        padding: '1px 8px',
        cursor: 'pointer',
      },
      // --- compact (phone) layout -------------------------------------------
      compactWrap: { position: 'relative', display: 'inline-flex', alignItems: 'center', flex: 'none' },
      compactChip: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 9px',
        borderRadius: 999,
        border: `1px solid ${T.border}`,
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
        fontSize: 11,
        lineHeight: 1,
        fontVariantNumeric: 'tabular-nums',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        userSelect: 'none',
        flex: 'none',
      },
      compactValue: { fontWeight: 600, letterSpacing: 0.2, opacity: 0.9 },
    }

    /** Narrow breakpoint — kept in sync with the mobile layout's own query. */
    const NARROW_QUERY = '(max-width: 1023px)'

    /**
     * One poller shared by every mounted chip, so the desktop header chip and
     * the phone composer chip never double the request rate when the viewport
     * crosses the breakpoint.
     */
    const store = { payload: null, error: null, loading: false, listeners: new Set(), started: false }

    function publish() {
      for (const listener of Array.from(store.listeners)) listener()
    }

    async function loadQuota(refresh) {
      store.loading = true
      publish()
      try {
        const response = await fetch(API + (refresh ? '?refresh=1' : ''), {
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        store.payload = await response.json()
        store.error = null
      } catch (reason) {
        store.error = reason instanceof Error ? reason.message : String(reason)
      } finally {
        store.loading = false
        publish()
      }
    }

    function startPolling() {
      if (store.started || typeof document === 'undefined') return
      store.started = true
      void loadQuota(false)
      setInterval(() => {
        if (document.visibilityState !== 'hidden') void loadQuota(false)
      }, REFRESH_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void loadQuota(false)
      })
    }

    function useQuota() {
      const [, force] = React.useReducer((tick) => tick + 1, 0)
      React.useEffect(() => {
        store.listeners.add(force)
        startPolling()
        return () => {
          store.listeners.delete(force)
        }
      }, [])
      return store
    }

    function useNarrow() {
      const [narrow, setNarrow] = React.useState(() =>
        typeof window === 'undefined' ? false : window.matchMedia(NARROW_QUERY).matches,
      )
      React.useEffect(() => {
        const query = window.matchMedia(NARROW_QUERY)
        const onChange = () => setNarrow(query.matches)
        onChange()
        query.addEventListener('change', onChange)
        return () => query.removeEventListener('change', onChange)
      }, [])
      return narrow
    }

    /**
     * Header chip + popover. Props are empty in production; `initialData` exists
     * so the component can be rendered outside the browser for a snapshot test.
     */
    function QuotaChip(props) {
      const mode = props && props.mode === 'compact' ? 'compact' : 'full'
      const narrow = useNarrow()
      const state = useQuota()
      const initial = props && props.initialData ? props.initialData : null
      const [open, setOpen] = React.useState(false)
      const [anchor, setAnchor] = React.useState(null)
      const wrap = React.useRef(null)
      const popRef = React.useRef(null)

      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const target = event.target
          const inside =
            (wrap.current !== null && wrap.current.contains(target)) ||
            (popRef.current !== null && popRef.current.contains(target))
          if (!inside) setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      // The phone chip lives inside the composer, which may clip absolutely
      // positioned children — so its popover is portalled to <body> and placed
      // with `fixed` viewport coordinates, clamped inside the screen.
      React.useEffect(() => {
        if (!open || mode !== 'compact' || typeof window === 'undefined') return undefined
        const place = () => {
          const element = wrap.current
          if (element === null) return
          const box = element.getBoundingClientRect()
          const width = Math.min(320, window.innerWidth - 24)
          const left = Math.min(
            Math.max(8, box.right - width),
            Math.max(8, window.innerWidth - width - 12),
          )
          setAnchor({
            left,
            width,
            bottom: Math.max(12, window.innerHeight - box.top + 8),
          })
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [open, mode])

      // Only the chip matching the current layout renders; the other instance
      // stays mounted (hook order intact) and returns null.
      if (mode === 'compact' ? !narrow : narrow) return null

      const payload = state.payload ?? initial
      const error = state.error
      const loading = state.loading
      const load = loadQuota
      const quota = payload === null ? null : payload.quota
      const tone = toneOf(quota ?? undefined)
      const toggle = () => setOpen((value) => !value)
      const onChipKeyDown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          toggle()
        }
      }

      let chipLabel = 'OpenCode Go'
      let chipValue = null
      let chipAlt = null
      let chipTitle = 'OpenCode Go 套餐额度'

      if (quota !== null && quota.configured === false) {
        chipAlt = `未配置 ${quota.ref}`
      } else if (quota !== null && quota.state === 'error') {
        chipAlt = '查询失败'
        chipTitle = `OpenCode Go 额度查询失败：${quota.error}`
      } else if (quota !== null) {
        chipValue = `本月已用 ${pct(usedOf(quota, 'monthly'))}%`
        chipAlt = `5h ${pct(quota.used.rolling)}% · 本周 ${pct(quota.used.weekly)}%`
      } else if (error !== null) {
        chipAlt = '查询失败'
        chipTitle = error
      } else {
        chipAlt = '加载中…'
      }

      const usedMonthly = usedOf(quota, 'monthly')
      // Phone: anchored with `fixed` to the chip and opened upward, so neither
      // the composer's clipping nor the on-screen keyboard can swallow it.
      const popoverStyle =
        mode === 'compact'
          ? {
              ...styles.popover,
              position: 'fixed',
              top: 'auto',
              right: 'auto',
              left: anchor === null ? 12 : anchor.left,
              bottom: anchor === null ? 72 : anchor.bottom,
              width: anchor === null ? 'min(320px, calc(100vw - 24px))' : anchor.width,
              maxHeight: 'calc(100vh - 96px)',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              zIndex: 1000,
            }
          : styles.popover

      const popover = open
        ? h(
            'div',
            { ref: popRef, style: popoverStyle, role: 'dialog', 'aria-label': 'OpenCode Go 额度' },
            quota === null || quota.configured === false || quota.state === 'error'
              ? h(
                  'div',
                  null,
                  h('div', { style: styles.popHead }, h('span', { style: styles.popTitle }, 'OpenCode Go')),
                  h(
                    'div',
                    { style: { marginTop: 6, color: T.muted } },
                    quota === null
                      ? '还没有数据。'
                      : quota.configured === false
                        ? `没有找到凭据 ${quota.ref}。`
                        : `查询失败：${quota.error}`,
                  ),
                )
              : h(
                  'div',
                  null,
                  h(
                    'div',
                    { style: styles.popHead },
                    h('span', { style: styles.popTitle }, 'OpenCode Go'),
                    h('span', { style: { color: tone } }, `${pct(usedMonthly)}%`),
                  ),
                  h('div', { style: { color: T.muted, marginTop: 2 } }, `本月已用 · 剩余 ${pct(100 - usedMonthly)}%`),
                  h(
                    'div',
                    { style: styles.popBar },
                    h('i', { style: { ...styles.fill, width: `${usedMonthly}%`, background: tone } }),
                  ),
                  WINDOWS.map((window) =>
                    h(
                      'div',
                      { key: window, style: styles.row },
                      h('span', { style: styles.rowLabel }, WINDOW_LABEL[window]),
                      h(
                        'span',
                        { style: styles.rowValue },
                        `已用 ${pct(quota.used[window])}%`,
                        h('span', { style: { color: T.faint } }, ` · ${quota.reset[window]} 重置`),
                      ),
                    ),
                  ),
                ),
            h(
              'div',
              { style: styles.foot },
              h(
                'span',
                null,
                h('a', { href: CONSOLE_URL, target: '_blank', rel: 'noreferrer', style: styles.link }, '控制台 ↗'),
                h('span', null, `　${clock(payload === null ? null : payload.generatedAt)} 更新 · ${BUILD}`),
              ),
              h(
                'button',
                {
                  type: 'button',
                  style: styles.button,
                  disabled: loading,
                  onClick: () => load(true),
                },
                loading ? '…' : '刷新',
              ),
            ),
          )
        : null

      const compactText =
        quota !== null && quota.configured !== false && quota.state !== 'error' ? `${pct(100 - usedMonthly)}%` : '—'

      const chipNode =
        mode === 'compact'
          ? h(
              'button',
              {
                type: 'button',
                className: 'dsh-oq-chip dsh-oq-chip--compact',
                'data-open': open ? 'true' : 'false',
                style: open ? { ...styles.compactChip, ...styles.chipActive } : styles.compactChip,
                title: chipTitle,
                onClick: toggle,
                onKeyDown: onChipKeyDown,
                'aria-expanded': open,
                'aria-haspopup': 'dialog',
              },
              h('span', { style: { ...styles.dot, background: tone } }),
              h('span', { style: styles.compactValue }, compactText),
            )
          : h(
          'button',
          {
            type: 'button',
            className: 'dsh-oq-chip',
            'data-open': open ? 'true' : 'false',
            style: open ? { ...styles.chip, ...styles.chipActive } : styles.chip,
            title: chipTitle,
            onClick: toggle,
            onKeyDown: onChipKeyDown,
            'aria-expanded': open,
            'aria-haspopup': 'dialog',
          },
          h('span', { style: { ...styles.dot, background: tone } }),
          h('span', { style: styles.label }, chipLabel),
          quota !== null && quota.configured !== false && quota.state !== 'error'
            ? h(
                'span',
                { style: styles.track },
                h('i', {
                  style: {
                    ...styles.fill,
                    width: `${usedMonthly}%`,
                    background: tone,
                  },
                }),
              )
            : null,
          chipValue !== null ? h('span', { style: styles.value }, chipValue) : null,
          chipAlt !== null ? h('span', { style: styles.alt }, chipAlt) : null,
          h('span', { style: styles.chevron }, open ? '▴' : '▾'),
        )

      // Phone: portal the popover to <body> so the composer's clipping and
      // stacking contexts cannot crop or bury it.
      const popoverNode =
        mode === 'compact' && popover !== null && typeof document !== 'undefined'
          ? ReactDOM.createPortal(popover, document.body)
          : popover

      return h(
        'div',
        { ref: wrap, style: mode === 'compact' ? styles.compactWrap : styles.wrap },
        chipNode,
        popoverNode,
      )
    }

    /**
     * Client plugin body: register beside the mode / subagent / job chips in the
     * Session header. `inject` waits for the declaration, so load order is free.
     * @param ctx - client root context.
     */
    /** Last-resort focus CSS: beats any author rule that would repaint the browser ring. */
    function installStyle() {
      if (typeof document === 'undefined' || document.getElementById('dsh-opencode-quota-style') !== null) return
      const style = document.createElement('style')
      style.id = 'dsh-opencode-quota-style'
      style.textContent =
        '.dsh-oq-chip,.dsh-oq-chip:focus,.dsh-oq-chip:focus-visible{outline:none!important;box-shadow:none!important}'
        + '.dsh-oq-chip[data-open="false"]{border-color:transparent!important}'
        + '.dsh-oq-chip--compact{flex:none!important;min-width:0!important}'
        // 移动抽屉（dsh-pocket）是 z-index 1200，会把宿主 portal 出来的
        // 弹窗压在下面：看得见、点不到。弹窗抬到 1300。
        + '[role="dialog"],[aria-modal="true"]{z-index:1300!important}'
        // 遮罩层自己只有 1000：子元素再高也翻不出去，整块弹窗会被抽屉压住。
        + '[class$="_overlay"]:has([aria-modal="true"]){z-index:1400!important}'
        // 菜单要比遮罩层（1400）更高，否则弹窗里的下拉菜单会被压在遮罩下面，
        // 看起来能点、实际点到的是弹窗内容。放到 1500。
        + '[role="menu"],[role="listbox"],[role="tooltip"],'
        + '[data-radix-popper-content-wrapper]{z-index:1500!important}'
        // 目标条上的暂停/编辑/清除只有 28px，手机上很难点准，放大到 34px。
        + '@media (max-width:1023px){[aria-label="清除目标"],[aria-label="暂停目标"],'
        + '[aria-label="编辑目标"],[aria-label="保存目标"],[aria-label="恢复目标"]'
        + '{min-width:34px!important;min-height:34px!important}}'
      document.head.appendChild(style)
    }

    function apply(ctx) {
      installStyle()
      ctx.slots.inject('conversation.session.header.actions', () =>
        ctx.slots.register(
          { name: 'conversation.session.header.actions', id: 'opencode-quota', order: 30 },
          (props) => h(QuotaChip, Object.assign({}, props, { mode: 'full' })),
        ),
      )
      // Phones: the mobile layout squeezes the session header, so the chip
      // moves next to the composer controls, where there is spare room.
      ctx.slots.inject('conversation.input.right', () =>
        ctx.slots.register(
          { name: 'conversation.input.right', id: 'opencode-quota-mobile', order: 20 },
          (props) => h(QuotaChip, Object.assign({}, props, { mode: 'compact' })),
        ),
      )
    }

    exports.apply = apply
    exports.inject = ['slots']
    exports.QuotaChip = QuotaChip
    return module.exports
  },
})
