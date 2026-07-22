// @vitest-environment jsdom

import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthStatus } from '../../shared/agent'
import { AuthControls } from './AuthControls'

const { mockLogin, mockLogout, mockSignup, MockAuthClientError } = vi.hoisted(() => {
  class MockAuthClientError extends Error {
    readonly errorCode: string | null
    readonly status: number

    constructor(message: string, status: number, errorCode: string | null = null) {
      super(message)
      this.name = 'AuthClientError'
      this.errorCode = errorCode
      this.status = status
    }
  }

  return {
    mockLogin: vi.fn(),
    mockLogout: vi.fn(),
    mockSignup: vi.fn(),
    MockAuthClientError,
  }
})

vi.mock('../lib/authClient', () => ({
  AuthClientError: MockAuthClientError,
  login: mockLogin,
  logout: mockLogout,
  signup: mockSignup,
}))

const guestAuth: AuthStatus = {
  kind: 'guest',
  guest_session_id: 'guest-1',
}

function AuthHarness({
  initialAuth = guestAuth,
  nextAuth = initialAuth,
}: Readonly<{
  initialAuth?: AuthStatus
  nextAuth?: AuthStatus
}>) {
  const [auth, setAuth] = useState(initialAuth)

  return (
    <AuthControls
      auth={auth}
      onAuthResolved={async () => {
        setAuth(nextAuth)
      }}
    />
  )
}

describe('AuthControls', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('fires signup with the expected payload on submit', async () => {
    mockSignup.mockResolvedValue({ ok: true, accessToken: 'signup-token' })

    render(<AuthHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'test@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => {
      expect(mockSignup).toHaveBeenCalledWith('Test User', 'test@example.com', 'Password12345')
    })
  })

  it('renders the invalid-credentials state for a wrong password login', async () => {
    mockLogin.mockRejectedValue(new MockAuthClientError('invalid email or password', 401, 'AUTH_INVALID_CREDENTIALS'))

    render(<AuthHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password' } })
    const loginForm = screen.getByText('Log in to resume').closest('form')
    if (!loginForm) {
      throw new Error('expected login form')
    }

    fireEvent.click(within(loginForm).getByRole('button', { name: 'Log in' }))

    expect((await screen.findByRole('alert')).textContent).toContain('Invalid email or password.')
  })

  it('renders the weak-password state for a rejected signup', async () => {
    mockSignup.mockRejectedValue(
      new MockAuthClientError(
        'password must be at least 12 characters and include uppercase, lowercase, and a number',
        400,
        'AUTH_WEAK_PASSWORD',
      ),
    )

    render(<AuthHarness />)

    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'test@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'weakpass' } })
    const signupForm = screen.getAllByText('Create account')[0]?.closest('form')
    if (!signupForm) {
      throw new Error('expected signup form')
    }

    fireEvent.click(within(signupForm).getByRole('button', { name: 'Create account' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Password must be at least 12 characters and include uppercase, lowercase, and a number.',
    )
  })

  it('updates the visible auth state after a successful login refresh', async () => {
    mockLogin.mockResolvedValue({ ok: true, accessToken: 'login-token' })

    render(
      <AuthHarness
        nextAuth={{
          kind: 'authenticated',
          user: {
            id: 'user-1',
            email: 'owner@example.com',
          },
        }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password12345' } })
    const loginForm = screen.getByText('Log in to resume').closest('form')
    if (!loginForm) {
      throw new Error('expected login form')
    }

    fireEvent.click(within(loginForm).getByRole('button', { name: 'Log in' }))

    expect(await screen.findByText('Signed in as owner@example.com')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy()
  })
})