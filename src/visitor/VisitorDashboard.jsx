import { useEffect, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import './visitor.css'

const STORAGE_KEY = 'campuspass_visitors'
const SECURITY_USER = 'security'
const SECURITY_PASS = 'campus123'

function getVisitors() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
  } catch {
    return []
  }
}

function getGPS() {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null)

    navigator.geolocation.getCurrentPosition(
      p => resolve({
        latitude: p.coords.latitude,
        longitude: p.coords.longitude,
        accuracy: p.coords.accuracy,
        time: new Date().toISOString()
      }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 }
    )
  })
}

export default function VisitorDashboard() {
  const [page, setPage] = useState('home')
  const [visitors, setVisitors] = useState(getVisitors)
  const [selected, setSelected] = useState(null)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const [form, setForm] = useState({
    name: '',
    phone: '',
    purpose: '',
    department: '',
    host: ''
  })

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [passId, setPassId] = useState('')
  const [scanning, setScanning] = useState(false)

  const scannerRef = useRef(null)
  const startingRef = useRef(false)
  const selectedRef = useRef(null)

  useEffect(() => {
    selectedRef.current = selected
  }, [selected])

  useEffect(() => {
    const sync = e => {
      if (e.key === STORAGE_KEY) {
        setVisitors(getVisitors())
      }
    }

    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const updateForm = (field, value) => {
    setForm(old => ({ ...old, [field]: value }))
  }

  const saveVisitors = list => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
    setVisitors(list)
  }

  const registerVisitor = async e => {
    e.preventDefault()
    setLoading(true)
    setMessage('')

    try {
      const location = await getGPS()

      const visitor = {
        ...form,
        id: 'CP-' + Date.now().toString(36).toUpperCase(),
        createdAt: new Date().toISOString(),
        visitorLocation: location,
        gateLocation: null,
        checkoutLocation: null,
        checkIn: null,
        checkOut: null,
        status: 'Expected'
      }

      const updated = [visitor, ...getVisitors()]
      saveVisitors(updated)
      setSelected(visitor)

      setForm({
        name: '',
        phone: '',
        purpose: '',
        department: '',
        host: ''
      })

      setPage('pass')
    } catch {
      setMessage('Registration failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const qrURL = id =>
    `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(id)}`

  const securityLogin = e => {
    e.preventDefault()

    if (username === SECURITY_USER && password === SECURITY_PASS) {
      setMessage('')
      setPassword('')
      setPage('security')
    } else {
      setMessage('Invalid security username or password.')
    }
  }

  const verifyVisitor = id => {
    const cleanId = String(id || '').trim()

    if (!cleanId) {
      setMessage('Enter or scan a visitor pass ID.')
      return
    }

    const list = getVisitors()
    setVisitors(list)

    const visitor = list.find(v => v.id === cleanId)

    if (!visitor) {
      setSelected(null)
      setMessage('Visitor not found. Invalid QR pass.')
      return
    }

    setSelected(visitor)
    setPassId(visitor.id)
    setMessage('Visitor verified successfully.')
  }

  const saveUpdatedVisitor = updated => {
    const list = getVisitors().map(v =>
      v.id === updated.id ? updated : v
    )

    saveVisitors(list)
    setSelected(updated)
  }

  const checkIn = async () => {
    const visitor = selectedRef.current
    if (!visitor || visitor.checkIn) return

    setLoading(true)
    const location = await getGPS()

    const updated = {
      ...visitor,
      checkIn: new Date().toISOString(),
      gateLocation: location,
      status: 'Inside Campus'
    }

    saveUpdatedVisitor(updated)
    setMessage('Visitor checked in successfully.')
    setLoading(false)
  }

  const checkOut = async () => {
    const visitor = selectedRef.current
    if (!visitor || !visitor.checkIn || visitor.checkOut) return

    setLoading(true)
    const location = await getGPS()

    const updated = {
      ...visitor,
      checkOut: new Date().toISOString(),
      checkoutLocation: location,
      status: 'Checked Out'
    }

    saveUpdatedVisitor(updated)
    setMessage('Visitor checked out successfully.')
    setLoading(false)
  }


    const stopScanner = async () => {
    const scanner = scannerRef.current
    if (!scanner) return

    scannerRef.current = null
    setScanning(false)

    try {
      if (scanner.isScanning) await scanner.stop()
      await scanner.clear()
    } catch (error) {
      console.warn('Scanner stop:', error)
    }
  }

  const startScanner = async () => {
    if (startingRef.current || scannerRef.current) return

    startingRef.current = true
    setMessage('Starting camera...')

    const scanner = new Html5Qrcode('campuspass-reader')
    scannerRef.current = scanner

    try {
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 230, height: 230 },
          disableFlip: false
        },
        decodedText => {
          const scannedId = decodedText.trim()

          if (!/^CP-[A-Z0-9]+$/i.test(scannedId)) {
            setMessage('Invalid QR. Please scan a CampusPass QR code.')
            return
          }

          const visitor = getVisitors().find(
            v => String(v.id).toUpperCase() === scannedId.toUpperCase()
          )

          if (!visitor) {
            setMessage('Visitor not found. Keep scanning.')
            return
          }

          setPassId(visitor.id)
          verifyVisitor(visitor.id)
          stopScanner()
        },
        () => {}
      )

      setScanning(true)
      setMessage('Camera active. Waiting for a valid visitor QR...')
    } catch (error) {
      console.error('Camera scanner error:', error)
      scannerRef.current = null

      try {
        await scanner.clear()
      } catch {}

      setMessage('Camera failed. Check camera permission.')
    } finally {
      startingRef.current = false
    }
  }

  useEffect(() => {
    return () => {
      const scanner = scannerRef.current

      if (scanner) {
        scanner.stop().catch(() => {}).finally(() => {
          scanner.clear().catch(() => {})
        })
      }
    }
  }, [])

  const openPage = async nextPage => {
    if (scannerRef.current) await stopScanner()

    setMessage('')
    setSelected(null)
    setPage(nextPage)
  }

  const locationText = location =>
    location
      ? `${location.latitude}, ${location.longitude}`
      : 'Location not available'

  return (
    <div className="visitor-app">

      <header className="visitor-header">
        <div className="visitor-brand">
          <span className="visitor-logo">C</span>
          <div>
            <h2>CampusPass</h2>
            <small>VISITOR & SECURITY MANAGEMENT</small>
          </div>
        </div>

        <span className="security-label">
          {page === 'security' ? 'SECURITY PORTAL' : 'CAMPUS ACCESS'}
        </span>
      </header>

      <main className="visitor-main">

        {page === 'home' && (
          <>
            <div className="visitor-heading">
              <div>
                <span className="visitor-eyebrow">WELCOME</span>
                <h1>CampusPass</h1>
                <p>QR-Based Classroom Attendance and Visitor Management</p>
              </div>
            </div>

            <section className="visitor-panel visitor-form-panel">
              <h2>Select Your Portal</h2>

              <div className="gate-actions">
                <button
                  className="visitor-primary"
                  onClick={() => openPage('register')}
                >
                  Visitor Registration
                </button>

                <button
                  className="visitor-secondary"
                  onClick={() => openPage('login')}
                >
                  Security Login
                </button>
              </div>
            </section>
          </>
        )}

        {page === 'register' && (
          <>
            <div className="visitor-heading">
              <div>
                <span className="visitor-eyebrow">VISITOR PORTAL</span>
                <h1>Visitor Registration</h1>
                <p>Enter your details to generate an entry pass.</p>
              </div>
            </div>

            <section className="visitor-panel visitor-form-panel">
              <h2>Visitor Information</h2>

              <form onSubmit={registerVisitor}>
                <div className="visitor-form-grid">

                  <label>
                    Full Name *
                    <input required value={form.name}
                      onChange={e => updateForm('name', e.target.value)}
                      placeholder="Enter full name" />
                  </label>

                  <label>
                    Phone Number *
                    <input required type="tel" value={form.phone}
                      onChange={e => updateForm('phone', e.target.value)}
                      placeholder="Enter phone number" />
                  </label>

                  <label>
                    Purpose of Visit *
                    <select required value={form.purpose}
                      onChange={e => updateForm('purpose', e.target.value)}>
                      <option value="">Select purpose</option>
                      <option>Meeting</option>
                      <option>Official Work</option>
                      <option>Guest Lecture</option>
                      <option>Parent Visit</option>
                      <option>Delivery</option>
                      <option>Other</option>
                    </select>
                  </label>

                  <label>
                    Department *
                    <select required value={form.department}
                      onChange={e => updateForm('department', e.target.value)}>
                      <option value="">Select department</option>
                      <option>Computer Science</option>
                      <option>Information Science</option>
                      <option>Electronics</option>
                      <option>Mechanical</option>
                      <option>Administration</option>
                      <option>Other</option>
                    </select>
                  </label>

                  <label className="visitor-full-field">
                    Person to Meet *
                    <input required value={form.host}
                      onChange={e => updateForm('host', e.target.value)}
                      placeholder="Enter faculty or staff name" />
                  </label>
                </div>

                <div className="visitor-gps-note">
                  📍 Location will be recorded if GPS permission is granted.
                </div>

                {message && <p className="gate-error">{message}</p>}

                <button className="visitor-primary visitor-submit"
                  type="submit" disabled={loading}>
                  {loading ? 'Registering...' : 'Register & Generate QR Pass →'}
                </button>
              </form>

              <button className="visitor-secondary visitor-submit"
                onClick={() => openPage('home')}>
                Back to Home
              </button>
            </section>
          </>
        )}

                {page === 'pass' && selected && (
          <>
            <div className="visitor-heading">
              <div>
                <span className="visitor-eyebrow">REGISTRATION SUCCESSFUL</span>
                <h1>Your Visitor Pass</h1>
                <p>Show this QR code to the security guard.</p>
              </div>
            </div>

            <section className="visitor-pass">
              <div className="pass-brand">
                CAMPUSPASS
                <span>VISITOR ENTRY PASS</span>
              </div>

              <div className="pass-body">
                <div>
                  <small>VISITOR NAME</small>
                  <h2>{selected.name}</h2>
                  <p>{selected.purpose} · {selected.department}</p>
                  <p>Meeting: {selected.host}</p>
                  <p>Phone: {selected.phone}</p>
                </div>

                <img src={qrURL(selected.id)} alt="Visitor QR Code" />
              </div>

              <div className="pass-id">PASS ID: {selected.id}</div>

              <span className="visitor-status pending">
                Awaiting Security Verification
              </span>

              <p className="pass-footer">
                One QR. Smarter Campus. Safer Access.
              </p>
            </section>

            <div className="gate-actions">
              <button className="visitor-primary"
                onClick={() => window.print()}>
                Print Visitor Pass
              </button>

              <button className="visitor-secondary"
                onClick={() => openPage('register')}>
                Register Another Visitor
              </button>

              <button className="visitor-secondary"
                onClick={() => openPage('home')}>
                Home
              </button>
            </div>
          </>
        )}

        {page === 'login' && (
          <section className="visitor-panel visitor-form-panel">
            <span className="visitor-eyebrow">AUTHORIZED PERSONNEL ONLY</span>
            <h1>Security Login</h1>
            <p>Sign in to access the Security Gate Dashboard.</p>

            <form onSubmit={securityLogin}>
              <label>
                Username
                <input required value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="Enter username" />
              </label>

              <label>
                Password
                <input required type="password" value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter password" />
              </label>

              {message && <p className="gate-error">{message}</p>}

              <button className="visitor-primary visitor-submit" type="submit">
                Login
              </button>
            </form>

            <button className="visitor-secondary visitor-submit"
              onClick={() => openPage('home')}>
              Back to Home
            </button>
          </section>
        )}

        {page === 'security' && (
          <>
            <div className="visitor-heading">
              <div>
                <span className="visitor-eyebrow">SECURITY CONTROL</span>
                <h1>Security Dashboard</h1>
                <p>Scan or manually verify visitor QR passes.</p>
              </div>
            </div>

            <section className="visitor-panel visitor-form-panel">
              <h2>Visitor Overview</h2>

              <div className="visitor-form-grid">
                <div>
                  <h2>{visitors.length}</h2>
                  <p>Total Visitors</p>
                </div>

                <div>
                  <h2>{visitors.filter(v => v.status === 'Inside Campus').length}</h2>
                  <p>Inside Campus</p>
                </div>

                <div>
                  <h2>{visitors.filter(v => v.status === 'Expected').length}</h2>
                  <p>Expected</p>
                </div>

                <div>
                  <h2>{visitors.filter(v => v.status === 'Checked Out').length}</h2>
                  <p>Checked Out</p>
                </div>
              </div>
            </section>

            <section className="visitor-panel visitor-form-panel">
              <h2>QR Camera Scanner</h2>

              <div
                id="campuspass-reader"
                style={{ width: '100%', maxWidth: 500, margin: '16px auto' }}
              />

              {!scanning ? (
                <button className="visitor-primary visitor-submit"
                  onClick={startScanner}>
                  Start Camera Scanner
                </button>
              ) : (
                <button className="visitor-secondary visitor-submit"
                  onClick={stopScanner}>
                  Stop Camera
                </button>
              )}

              <div className="visitor-form-grid" style={{ marginTop: 20 }}>
                <label className="visitor-full-field">
                  Enter Pass ID Manually
                  <input value={passId}
                    onChange={e => setPassId(e.target.value)}
                    placeholder="Example: CP-ABC123" />
                </label>
              </div>

              <button className="visitor-primary visitor-submit"
                onClick={() => verifyVisitor(passId)}>
                Verify Visitor
              </button>

              {message && <p className="gate-error">{message}</p>}
            </section>

            {selected && (
              <section className="visitor-panel visitor-form-panel">
                <h2>Verified Visitor Details</h2>

                <p><strong>Name:</strong> {selected.name}</p>
                <p><strong>Phone:</strong> {selected.phone}</p>
                <p><strong>Purpose:</strong> {selected.purpose}</p>
                <p><strong>Department:</strong> {selected.department}</p>
                <p><strong>Person to Meet:</strong> {selected.host}</p>
                <p><strong>Pass ID:</strong> {selected.id}</p>
                <p><strong>Status:</strong> {selected.status}</p>
                <p><strong>Check In:</strong> {selected.checkIn || 'Not checked in'}</p>
                <p><strong>Check Out:</strong> {selected.checkOut || 'Not checked out'}</p>
                <p><strong>Registration GPS:</strong> {locationText(selected.visitorLocation)}</p>
                <p><strong>Gate GPS:</strong> {locationText(selected.gateLocation)}</p>
                <p><strong>Checkout GPS:</strong> {locationText(selected.checkoutLocation)}</p>

                <div className="gate-actions">
                  <button className="visitor-primary"
                    disabled={!!selected.checkIn || loading}
                    onClick={checkIn}>
                    Check In
                  </button>

                  <button className="visitor-primary"
                    disabled={!selected.checkIn || !!selected.checkOut || loading}
                    onClick={checkOut}>
                    Check Out
                  </button>
                </div>
              </section>
            )}

            <section className="visitor-panel visitor-form-panel">
              <h2>Recent Visitor Records</h2>

              {visitors.length === 0 ? (
                <p>No visitors registered yet.</p>
              ) : (
                visitors.map(visitor => (
                  <div key={visitor.id}
                    style={{ padding: 12, borderBottom: '1px solid #ddd' }}>
                    <strong>{visitor.name}</strong>
                    <p>{visitor.id} · {visitor.status}</p>
                    <button className="visitor-secondary"
                      onClick={() => verifyVisitor(visitor.id)}>
                      View / Verify
                    </button>
                  </div>
                ))
              )}
            </section>

            <button className="visitor-secondary visitor-submit"
              onClick={() => {
                stopScanner()
                setSelected(null)
                setMessage('')
                setPage('home')
              }}>
              Logout
            </button>
          </>
        )}

      </main>
    </div>
  )
}