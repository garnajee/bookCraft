import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Card, Row, Empty, timeAgo } from '../components/Ui'
import Icon from '../components/Icon'
import { useNotifications, markAllRead, clearNotifications, checkFeed } from '../notifications'
import { db } from '../db'
import { tx } from '../i18n'
import { getUpdate } from '../notifications'
import { openAppUpdate } from '../appUpdater'

const KIND = {
  update: { icon: 'download', color: '#24a148' },
  news: { icon: 'bell', color: '#3e7bfa' },
  sync: { icon: 'refresh', color: '#2d9cdb' },
  share: { icon: 'users', color: '#9b51e0' },
  error: { icon: 'info', color: '#e5484d' },
  info: { icon: 'info', color: '#8e8e93' },
}

export default function Notifications() {
  const navigate = useNavigate()
  const list = useNotifications()
  useEffect(() => {
    checkFeed()
    // Marked as read when leaving the screen.
    return () => { markAllRead() }
  }, [])
  const open = (n) => {
    db.notifications.update(n.id, { read: 1 })
    if (n.kind === 'update') {
      const update = getUpdate()
      if (update) { void openAppUpdate(update); return }
    }
    if (!n.link) return
    if (n.link.startsWith('/')) navigate(n.link)
    else window.open(n.link, '_blank', 'noopener')
  }
  return (
    <Page title={tx("Notifications")} back="/settings"
      actions={list.length > 0 && <button className="icon-btn" aria-label={tx("Clear all")} onClick={() => clearNotifications()}><Icon name="trash" /></button>}>
      {list.length === 0 ? (
        <Empty icon="bell" title={tx("No notifications")} text={tx("Announcements, updates and sync events will appear here.")} />
      ) : (
        <Card>
          {list.map((n) => {
            const k = KIND[n.kind] || KIND.info
            return (
              <div key={n.id} className={n.read ? '' : 'unread'} style={{ display: 'contents' }}>
                <Row icon={k.icon} color={k.color} title={n.title} sub={`${n.body ? n.body + ' · ' : ''}${timeAgo(n.createdAt)}`}
                  end={n.read ? '' : <span className="sync-dot error" />} chevron={!!n.link} onClick={() => open(n)} />
              </div>
            )
          })}
        </Card>
      )}
    </Page>
  )
}
