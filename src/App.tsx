import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Menu,
  MessageSquarePlus,
  PencilLine,
  Trash2,
  Copy,
  Check,
  Search,
  MessageSquare,
  SendHorizonal,
  GripVertical,
  X,
  Circle,
} from 'lucide-react'
import openClawIcon from './assets/openclaw-icon.png'
import './App.css'

type Role = 'assistant' | 'user'

type Message = {
  id: string
  role: Role
  content: string
  createdAt: string
}

type Conversation = {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  messages: Message[]
}

type ChatResponse = {
  reply: string
}

type HealthResponse = {
  ok: boolean
}

type HealthState = 'checking' | 'online' | 'offline'
type ToastTone = 'default' | 'success' | 'danger'

type ToastState = {
  message: string
  tone: ToastTone
} | null

type PendingFakeStream = {
  conversationId: string
  fullText: string
}

type AppMode = 'main' | 'bubble'

type AppProps = {
  mode?: AppMode
}

const STORAGE_KEY = 'rowbot-desktop-conversations'
const ACTIVE_CONVERSATION_KEY = 'rowbot-desktop-active-conversation'
const SIDEBAR_WIDTH_KEY = 'rowbot-desktop-sidebar-width'
const FAKE_STREAM_MIN_CHUNK = 3
const FAKE_STREAM_MAX_CHUNK = 14
const FAKE_STREAM_TICK_MS = 18
const MINIMIZE_POLL_MS = 220
const RESTORE_GUARD_MS = 1500
const currentWindow = getCurrentWindow()

const createConversation = (title = 'Percakapan Baru'): Conversation => {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  }
}

function isMessage(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    (candidate.role === 'assistant' || candidate.role === 'user') &&
    typeof candidate.content === 'string' &&
    typeof candidate.createdAt === 'string'
  )
}

function isConversation(value: unknown): value is Conversation {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.updatedAt === 'string' &&
    Array.isArray(candidate.messages) &&
    candidate.messages.every(isMessage)
  )
}

function loadStoredConversations(): Conversation[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return [createConversation('Chat Utama')]

    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [createConversation('Chat Utama')]

    const validConversations = parsed.filter(isConversation)
    return validConversations.length > 0 ? validConversations : [createConversation('Chat Utama')]
  } catch {
    return [createConversation('Chat Utama')]
  }
}

function loadActiveConversationId(conversations: Conversation[]): string {
  const fallback = conversations[0]?.id ?? createConversation().id

  try {
    const stored = window.localStorage.getItem(ACTIVE_CONVERSATION_KEY)
    if (stored && conversations.some((conversation) => conversation.id === stored)) {
      return stored
    }
  } catch {
    // ignore local storage read failures for now
  }

  return fallback
}

function loadSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY)
    const value = raw ? Number(raw) : 248
    if (!Number.isFinite(value)) return 248
    return Math.min(320, Math.max(216, value))
  } catch {
    return 248
  }
}

function buildConversationTitle(firstUserMessage?: string): string {
  if (!firstUserMessage) return 'Percakapan Baru'
  return firstUserMessage.trim().slice(0, 32) || 'Percakapan Baru'
}

function nextFakeStreamChunkSize(remaining: string): number {
  if (!remaining) return 0

  const preferred = Math.min(
    FAKE_STREAM_MAX_CHUNK,
    Math.max(FAKE_STREAM_MIN_CHUNK, Math.ceil(remaining.length / 18)),
  )

  if (remaining.length <= preferred) return remaining.length

  let end = preferred
  const lookahead = remaining.slice(0, Math.min(remaining.length, preferred + 8))
  const newlineIndex = lookahead.lastIndexOf('\n')
  if (newlineIndex >= FAKE_STREAM_MIN_CHUNK) {
    return newlineIndex + 1
  }

  const boundary = Math.max(
    lookahead.lastIndexOf(' '),
    lookahead.lastIndexOf(','),
    lookahead.lastIndexOf('.'),
    lookahead.lastIndexOf('!'),
    lookahead.lastIndexOf('?'),
    lookahead.lastIndexOf(':'),
    lookahead.lastIndexOf(';'),
  )

  if (boundary >= FAKE_STREAM_MIN_CHUNK) {
    end = boundary + 1
  }

  return Math.min(end, remaining.length)
}

function CodeBlock({ children, className }: { children?: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false)
  const raw = String(children ?? '').replace(/\n$/, '')
  const language = className?.replace('language-', '')

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(raw)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="codeblock-shell">
      <div className="codeblock-toolbar">
        <span>{language || 'code'}</span>
        <button type="button" className="codeblock-copy-button" onClick={() => void handleCopy()}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? 'Tersalin' : 'Copy code'}</span>
        </button>
      </div>
      <pre>
        <code className={className}>{raw}</code>
      </pre>
    </div>
  )
}

function MarkdownMessage({ content }: { content: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        code(props) {
          const { inline, className, children, ...rest } = props as {
            inline?: boolean
            className?: string
            children?: ReactNode
          }

          if (inline) {
            return (
              <code className="inline-code" {...rest}>
                {children}
              </code>
            )
          }

          return <CodeBlock className={className}>{children}</CodeBlock>
        },
      }}
    >
      {content}
    </ReactMarkdown>
  )
}

function App({ mode = 'main' }: AppProps) {
  const [conversations, setConversations] = useState<Conversation[]>(() => loadStoredConversations())
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [sidebarWidth, setSidebarWidth] = useState(() => loadSidebarWidth())
  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    const initial = loadStoredConversations()
    return loadActiveConversationId(initial)
  })
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState>(null)
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const [health, setHealth] = useState<HealthState>('checking')
  const [healthDetail, setHealthDetail] = useState('Mengecek koneksi OpenClaw...')
  const [bubbleBusy, setBubbleBusy] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isSendingRef = useRef(false)
  const inputRef = useRef('')
  const pendingFakeStreamRef = useRef<PendingFakeStream | null>(null)
  const fakeStreamTimerRef = useRef<number | null>(null)
  const bubbleTransitionLockRef = useRef(false)
  const restoreGuardUntilRef = useRef(0)

  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeConversationId) ?? conversations[0],
    [conversations, activeConversationId],
  )

  const deleteTarget = useMemo(
    () => conversations.find((conversation) => conversation.id === deleteTargetId) ?? null,
    [conversations, deleteTargetId],
  )

  const messages = activeConversation?.messages ?? []

  const filteredMessages = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    if (!keyword) return messages

    return messages.filter((message) => {
      const actor = message.role === 'assistant' ? 'rowbot' : 'tuan'
      return (
        message.content.toLowerCase().includes(keyword) ||
        actor.includes(keyword) ||
        new Date(message.createdAt)
          .toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          .toLowerCase()
          .includes(keyword)
      )
    })
  }, [messages, search])

  const canSend = useMemo(
    () => input.trim().length > 0 && !isSending && health !== 'offline',
    [input, isSending, health],
  )

  useEffect(() => {
    inputRef.current = input
  }, [input])

  useEffect(() => {
    isSendingRef.current = isSending
  }, [isSending])

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations))
    } catch {
      // ignore local storage write failures for now
    }
  }, [conversations])

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth))
    } catch {
      // ignore local storage write failures for now
    }
  }, [sidebarWidth])

  useEffect(() => {
    try {
      if (activeConversationId) {
        window.localStorage.setItem(ACTIVE_CONVERSATION_KEY, activeConversationId)
      }
    } catch {
      // ignore local storage write failures for now
    }
  }, [activeConversationId])

  useEffect(() => {
    if (!conversations.some((conversation) => conversation.id === activeConversationId)) {
      setActiveConversationId(conversations[0]?.id ?? createConversation().id)
    }
  }, [conversations, activeConversationId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, isSending, filteredMessages.length, activeConversationId])

  useEffect(() => {
    if (!toast) return undefined
    const timeoutId = window.setTimeout(() => setToast(null), 2200)
    return () => window.clearTimeout(timeoutId)
  }, [toast])

  useEffect(() => {
    const checkHealth = async () => {
      try {
        const response = await invoke<HealthResponse>('check_openclaw_health')
        if (response.ok) {
          setHealth('online')
          setHealthDetail('Connected')
        } else {
          setHealth('offline')
          setHealthDetail('OpenClaw tidak sehat')
        }
      } catch (error) {
        setHealth('offline')
        setHealthDetail(
          error instanceof Error ? error.message : 'Tidak bisa menghubungi OpenClaw lokal',
        )
      }
    }

    void checkHealth()
    const intervalId = window.setInterval(() => void checkHealth(), 15000)
    return () => window.clearInterval(intervalId)
  }, [])

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const nextWidth = Math.min(320, Math.max(216, event.clientX - 24))
      setSidebarWidth(nextWidth)
    }

    const stopResize = () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', stopResize)
    }

    const handleStartResize = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (!target?.closest('.sidebar-resizer')) return
      event.preventDefault()
      window.addEventListener('pointermove', handlePointerMove)
      window.addEventListener('pointerup', stopResize)
    }

    window.addEventListener('pointerdown', handleStartResize)
    return () => {
      window.removeEventListener('pointerdown', handleStartResize)
      stopResize()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (fakeStreamTimerRef.current != null) {
        window.clearTimeout(fakeStreamTimerRef.current)
      }
    }
  }, [])

  const updateConversationMessages = (
    conversationId: string,
    updater: (messages: Message[]) => Message[],
  ) => {
    setConversations((current) =>
      current.map((conversation) => {
        if (conversation.id !== conversationId) return conversation
        const nextMessages = updater(conversation.messages)
        const firstUserMessage = nextMessages.find((message) => message.role === 'user')?.content
        return {
          ...conversation,
          title: buildConversationTitle(firstUserMessage),
          updatedAt: new Date().toISOString(),
          messages: nextMessages,
        }
      }),
    )
  }

  const finishFakeStreaming = (messageId: string, fullText: string, conversationId: string) => {
    pendingFakeStreamRef.current = null
    if (fakeStreamTimerRef.current != null) {
      window.clearTimeout(fakeStreamTimerRef.current)
      fakeStreamTimerRef.current = null
    }

    updateConversationMessages(conversationId, (current) =>
      current.map((message) =>
        message.id === messageId ? { ...message, content: fullText } : message,
      ),
    )
    setStreamingMessageId((current) => (current === messageId ? null : current))
  }

  const startFakeStreaming = (messageId: string, fullText: string, conversationId: string) => {
    pendingFakeStreamRef.current = { conversationId, fullText }

    const tick = (offset: number) => {
      const pending = pendingFakeStreamRef.current
      if (!pending || pending.conversationId !== conversationId || pending.fullText !== fullText) {
        return
      }

      if (offset >= fullText.length) {
        finishFakeStreaming(messageId, fullText, conversationId)
        return
      }

      const remaining = fullText.slice(offset)
      const chunkSize = nextFakeStreamChunkSize(remaining)
      const nextOffset = offset + chunkSize
      const nextText = fullText.slice(0, nextOffset)

      updateConversationMessages(conversationId, (current) =>
        current.map((message) =>
          message.id === messageId ? { ...message, content: nextText } : message,
        ),
      )

      fakeStreamTimerRef.current = window.setTimeout(() => tick(nextOffset), FAKE_STREAM_TICK_MS)
    }

    tick(0)
  }

  const submitMessage = async () => {
    const trimmed = inputRef.current.trim()
    if (!trimmed || isSendingRef.current || health === 'offline' || !activeConversation) return

    isSendingRef.current = true
    const conversationId = activeConversation.id

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    }

    updateConversationMessages(conversationId, (current) => [...current, userMessage])
    setInput('')
    inputRef.current = ''
    setIsSending(true)

    try {
      const assistantMessageId = crypto.randomUUID()

      const response = await invoke<ChatResponse>('send_chat', {
        request: { message: trimmed },
      })

      const assistantMessage: Message = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
      }

      updateConversationMessages(conversationId, (current) => [...current, assistantMessage])
      setStreamingMessageId(assistantMessageId)
      startFakeStreaming(assistantMessageId, response.reply, conversationId)
      setHealth('online')
      setHealthDetail('Connected')
    } catch (error) {
      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content:
          error instanceof Error
            ? `Koneksi ke OpenClaw gagal:\n${error.message}`
            : `Koneksi ke OpenClaw gagal:\n${String(error)}`,
        createdAt: new Date().toISOString(),
      }

      updateConversationMessages(conversationId, (current) => [...current, assistantMessage])
      setHealth('offline')
      setHealthDetail('OpenClaw gagal merespons pesan terakhir')
      setToast({ message: 'Pesan gagal dikirim', tone: 'danger' })
      setStreamingMessageId(null)
    } finally {
      isSendingRef.current = false
      setIsSending(false)
      window.setTimeout(() => textareaRef.current?.focus(), 0)
    }
  }

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return
      if (event.shiftKey || event.isComposing) return

      event.preventDefault()
      event.stopPropagation()
      void submitMessage()
    }

    textarea.addEventListener('keydown', handler, true)
    return () => textarea.removeEventListener('keydown', handler, true)
  }, [health, activeConversationId])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await submitMessage()
  }

  const handleClearChat = () => {
    if (!activeConversation) return
    const resetConversation: Conversation = {
      ...activeConversation,
      title: 'Percakapan Baru',
      updatedAt: new Date().toISOString(),
      messages: [],
    }

    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === activeConversation.id ? resetConversation : conversation,
      ),
    )
    setSearch('')
    setToast({ message: 'Chat dibersihkan', tone: 'default' })
    window.setTimeout(() => textareaRef.current?.focus(), 0)
  }

  const handleCopyMessage = async (message: Message) => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopiedMessageId(message.id)
      setToast({ message: 'Pesan tersalin', tone: 'success' })
      window.setTimeout(
        () => setCopiedMessageId((current) => (current === message.id ? null : current)),
        1500,
      )
    } catch {
      setCopiedMessageId(null)
      setToast({ message: 'Gagal menyalin pesan', tone: 'danger' })
    }
  }

  const handleCreateConversation = () => {
    const nextConversation = createConversation(`Percakapan ${conversations.length + 1}`)
    setConversations((current) => [nextConversation, ...current])
    setActiveConversationId(nextConversation.id)
    setEditingConversationId(null)
    setEditingTitle('')
    setSearch('')
    setInput('')
    inputRef.current = ''
    setToast({ message: 'Percakapan baru dibuat', tone: 'success' })
    window.setTimeout(() => textareaRef.current?.focus(), 0)
  }

  const handleStartRename = (conversation: Conversation) => {
    setEditingConversationId(conversation.id)
    setEditingTitle(conversation.title)
  }

  const handleSaveRename = (conversationId: string) => {
    const nextTitle = editingTitle.trim() || 'Percakapan Baru'
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? { ...conversation, title: nextTitle, updatedAt: new Date().toISOString() }
          : conversation,
      ),
    )
    setEditingConversationId(null)
    setEditingTitle('')
    setToast({ message: 'Nama percakapan diperbarui', tone: 'success' })
  }

  const handleDeleteConversation = (conversationId: string) => {
    setDeleteTargetId(conversationId)
  }

  const confirmDeleteConversation = () => {
    if (!deleteTargetId) return

    if (conversations.length <= 1) {
      handleClearChat()
      setDeleteTargetId(null)
      return
    }

    const nextConversations = conversations.filter((conversation) => conversation.id !== deleteTargetId)
    setConversations(nextConversations)

    if (activeConversationId === deleteTargetId) {
      setActiveConversationId(nextConversations[0]?.id ?? '')
      setSearch('')
    }

    if (editingConversationId === deleteTargetId) {
      setEditingConversationId(null)
      setEditingTitle('')
    }

    setDeleteTargetId(null)
    setToast({ message: 'Percakapan dihapus', tone: 'default' })
  }

  const hideToBubble = async () => {
    if (mode !== 'main' || bubbleBusy || bubbleTransitionLockRef.current) return
    if (Date.now() < restoreGuardUntilRef.current) return

    bubbleTransitionLockRef.current = true
    setBubbleBusy(true)
    try {
      await invoke('hide_main_to_bubble')
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Gagal membuka bubble',
        tone: 'danger',
      })
    } finally {
      window.setTimeout(() => {
        bubbleTransitionLockRef.current = false
        setBubbleBusy(false)
      }, 180)
    }
  }

  const restoreFromBubble = async () => {
    if (mode !== 'bubble' || bubbleBusy || bubbleTransitionLockRef.current) return

    bubbleTransitionLockRef.current = true
    setBubbleBusy(true)
    try {
      await invoke('restore_main_from_bubble')
      restoreGuardUntilRef.current = Date.now() + RESTORE_GUARD_MS
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Gagal mengembalikan window utama',
        tone: 'danger',
      })
      bubbleTransitionLockRef.current = false
      setBubbleBusy(false)
      return
    }

    window.setTimeout(() => {
      bubbleTransitionLockRef.current = false
      setBubbleBusy(false)
    }, 220)
  }

  const handleBubbleClick = async () => {
    await restoreFromBubble()
  }

  useEffect(() => {
    if (mode !== 'main') return

    let disposed = false
    let checking = false

    const intervalId = window.setInterval(async () => {
      if (disposed || checking || bubbleBusy || bubbleTransitionLockRef.current) return
      if (Date.now() < restoreGuardUntilRef.current) return

      checking = true
      try {
        const minimized = await currentWindow.isMinimized()
        if (minimized) {
          await hideToBubble()
        }
      } catch {
        // noop
      } finally {
        checking = false
      }
    }, MINIMIZE_POLL_MS)

    return () => {
      disposed = true
      window.clearInterval(intervalId)
    }
  }, [mode, bubbleBusy])

  const statusLabel =
    health === 'checking'
      ? 'Checking...'
      : health === 'online'
        ? isSending || streamingMessageId
          ? 'Replying...'
          : 'Connected'
        : 'Offline'

  if (mode === 'bubble') {
    return (
      <main className="bubble-shell">
        <button
          type="button"
          className={`bubble-launcher ${bubbleBusy ? 'is-busy' : ''}`}
          data-tauri-drag-region
          onClick={() => void handleBubbleClick()}
          title="Buka RowBot Desktop"
          aria-label="Buka RowBot Desktop"
        >
          <span className="bubble-launcher-ring" aria-hidden="true" />
          <img src={openClawIcon} alt="OpenClaw" className="bubble-launcher-icon" />
          <span className="bubble-launcher-glow" aria-hidden="true" />
          <span className="bubble-launcher-status" aria-hidden="true">
            <Circle size={12} fill="currentColor" strokeWidth={0} />
          </span>
        </button>
      </main>
    )
  }

  return (
    <main
      className={`app-shell app-shell-split ${sidebarOpen ? 'sidebar-open' : 'sidebar-closed'}`}
      style={{ ['--sidebar-width' as string]: `${sidebarWidth}px` }}
    >
      <aside className={`sidebar ${sidebarOpen ? '' : 'hidden'}`}>
        <div className="sidebar-header">
          <div>
            <p className="eyebrow">RowBot Desktop</p>
            <h2>Percakapan</h2>
          </div>
          <button type="button" className="secondary-button icon-button" onClick={handleCreateConversation} title="Percakapan baru" aria-label="Percakapan baru">
            <MessageSquarePlus size={16} />
          </button>
        </div>

        <div className="conversation-list">
          {conversations.map((conversation) => {
            const latestMessage = conversation.messages[conversation.messages.length - 1]
            const isActive = conversation.id === activeConversationId
            const isEditing = conversation.id === editingConversationId

            return (
              <div
                key={conversation.id}
                className={`conversation-item-shell ${isActive ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className={`conversation-item ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setActiveConversationId(conversation.id)
                    setSearch('')
                  }}
                >
                  {isEditing ? (
                    <input
                      className="conversation-title-input"
                      value={editingTitle}
                      onChange={(event) => setEditingTitle(event.target.value)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          handleSaveRename(conversation.id)
                        }
                        if (event.key === 'Escape') {
                          setEditingConversationId(null)
                          setEditingTitle('')
                        }
                      }}
                      autoFocus
                    />
                  ) : (
                    <div className="conversation-item-title">{conversation.title}</div>
                  )}
                  <div className="conversation-item-preview">{latestMessage?.content ?? 'Belum ada pesan'}</div>
                  <div className="conversation-item-time">
                    {new Date(conversation.updatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </button>

                <div className="conversation-item-actions">
                  {isEditing ? (
                    <button
                      type="button"
                      className="conversation-action-button icon-button"
                      onClick={() => handleSaveRename(conversation.id)}
                      title="Simpan"
                      aria-label="Simpan"
                    >
                      <Check size={15} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="conversation-action-button icon-button"
                      onClick={() => handleStartRename(conversation)}
                      title="Rename"
                      aria-label="Rename"
                    >
                      <PencilLine size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="conversation-action-button icon-button danger"
                    onClick={() => handleDeleteConversation(conversation.id)}
                    title="Hapus"
                    aria-label="Hapus"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </aside>

      {sidebarOpen && (
        <div className="sidebar-resizer" aria-hidden="true" title="Resize sidebar">
          <GripVertical size={14} />
        </div>
      )}

      <section className="main-panel">
        <header className="topbar">
          <div className="topbar-title-group">
            <button
              type="button"
              className="sidebar-toggle icon-button"
              aria-label={sidebarOpen ? 'Sembunyikan panel percakapan' : 'Tampilkan panel percakapan'}
              title={sidebarOpen ? 'Sembunyikan panel percakapan' : 'Tampilkan panel percakapan'}
              onClick={() => setSidebarOpen((current) => !current)}
            >
              <Menu size={18} />
            </button>
            <div>
              <p className="eyebrow">RowBot Desktop</p>
              <h1>{activeConversation?.title ?? 'Internal Chat'}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            <div className={`status-pill status-pill-${health}`} title={healthDetail}>
              <span className={`status-dot ${isSending || streamingMessageId ? 'busy' : ''} ${health}`} />
              {statusLabel}
            </div>
          </div>
        </header>

        <section className="chat-panel" aria-label="Chat RowBot">
          <div className="messages-toolbar">
            <div className="messages-toolbar-actions">
              <div className="search-field">
                <Search size={15} />
                <input
                  className="search-input"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Cari di chat..."
                />
              </div>
              <button type="button" className="secondary-button" onClick={handleClearChat}>
                Clear chat
              </button>
            </div>
          </div>

          <div className="messages">
            {filteredMessages.map((message) => (
              <article key={message.id} className={`message message-${message.role} ${streamingMessageId === message.id ? 'message-streaming' : ''}`}>
                <div className={`message-meta ${streamingMessageId === message.id && message.role === 'assistant' ? 'message-meta-hidden' : ''}`}>
                  <span className="message-role-label">
                    <MessageSquare size={14} />
                    {message.role === 'assistant' ? 'RowBot' : 'Tuan'}
                  </span>
                  <time dateTime={message.createdAt}>
                    {new Date(message.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <div className="message-markdown">
                  <MarkdownMessage content={message.content} />
                </div>
                <div className="message-actions">
                  <button
                    type="button"
                    className="message-copy-button icon-button"
                    onClick={() => void handleCopyMessage(message)}
                    title={copiedMessageId === message.id ? 'Tersalin' : 'Copy'}
                    aria-label={copiedMessageId === message.id ? 'Tersalin' : 'Copy'}
                  >
                    {copiedMessageId === message.id ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </div>
              </article>
            ))}

            {!filteredMessages.length && (
              <div className="empty-state">Tidak ada pesan yang cocok dengan pencarian.</div>
            )}

            {isSending && (
              <article className="message message-assistant pending">
                <div className="message-meta">RowBot</div>
                <div className="typing-indicator" aria-label="RowBot sedang membalas">
                  <span />
                  <span />
                  <span />
                </div>
              </article>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form className="composer composer-compact composer-inline" onSubmit={handleSubmit}>
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={health === 'offline' ? 'OpenClaw offline...' : 'Ketik pesan untuk RowBot...'}
              rows={2}
              disabled={health === 'offline'}
            />
            <div className="composer-actions composer-actions-compact composer-actions-inline">
              <button type="submit" disabled={!canSend} className="send-icon-button" aria-label={isSending ? 'Mengirim...' : 'Kirim'} title={isSending ? 'Mengirim...' : 'Kirim'}>
                {isSending ? <Check size={16} /> : <SendHorizonal size={16} />}
              </button>
            </div>
          </form>
        </section>
      </section>

      {toast && (
        <div className={`toast toast-${toast.tone}`}>
          <span>{toast.message}</span>
          <button type="button" className="toast-close icon-button" onClick={() => setToast(null)} aria-label="Tutup notifikasi">
            <X size={14} />
          </button>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3>Hapus percakapan?</h3>
            <p>
              Percakapan <strong>{deleteTarget.title}</strong> akan dihapus dari UI lokal ini.
            </p>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setDeleteTargetId(null)}>
                Batal
              </button>
              <button type="button" className="conversation-action-button danger" onClick={confirmDeleteConversation}>
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

export default App
