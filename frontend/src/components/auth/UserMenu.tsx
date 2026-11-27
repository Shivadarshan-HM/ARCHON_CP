import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, LogOut, ShieldCheck, User as UserIcon } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'

export function UserMenu() {
  const { user, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  if (!user) return null

  const email = user.email || 'developer@archon'
  const initial = email[0].toUpperCase()

  const handleSignOut = async () => {
    setOpen(false)
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="user-menu-wrap" ref={menuRef}>
      <button
        type="button"
        className="user-menu-btn"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="true"
        title={email}
      >
        <span className="user-menu-avatar">{initial}</span>
        <span className="user-menu-email">{email}</span>
        <ChevronDown size={13} className={`user-menu-chevron ${open ? 'is-open' : ''}`} />
      </button>

      {open && (
        <div className="user-menu-dropdown" role="menu">
          <div className="user-menu-header">
            <span className="user-menu-kicker">PERSONAL WORKSPACE</span>
            <strong className="user-menu-fullname" title={email}>
              {email}
            </strong>
            <span className="user-menu-tier">
              <span className="status-dot" aria-hidden="true" />
              <span>Multi-Tenant Auth Verified</span>
            </span>
          </div>

          <div className="user-menu-divider" />

          <button
            type="button"
            className="user-menu-item is-danger"
            role="menuitem"
            onClick={handleSignOut}
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      )}
    </div>
  )
}
