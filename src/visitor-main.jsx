
import React from 'react'
import { createRoot } from 'react-dom/client'
import VisitorDashboard from './visitor/VisitorDashboard'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <VisitorDashboard />
  </React.StrictMode>
)
