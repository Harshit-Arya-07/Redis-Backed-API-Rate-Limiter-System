import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

function App() {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('token'));
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [registerForm, setRegisterForm] = useState({ username: '', email: '', password: '', tier: 'standard' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedEndpoint, setSelectedEndpoint] = useState('/api/data/light');
  const [rateLimit, setRateLimit] = useState(null);
  const [countdown, setCountdown] = useState(0);
  const [requestLog, setRequestLog] = useState([]);
  const [requestHistory, setRequestHistory] = useState([]);
  const [loading, setLoading] = useState(false);

  const endpoints = [
    { path: '/api/health', method: 'GET', limit: '1000/min' },
    { path: '/api/data/light', method: 'GET', limit: 'Tier-based' },
    { path: '/api/data/heavy', method: 'GET', limit: '10/min (Token Bucket)' },
    { path: '/api/data/export', method: 'GET', limit: '5/5min' },
    { path: '/api/search', method: 'GET', limit: '50/min' },
    { path: '/api/auth/login', method: 'POST', limit: '5/min' },
  ];

  useEffect(() => {
    if (token) {
      fetchUserInfo();
    }
  }, [token]);

  useEffect(() => {
    if (rateLimit && rateLimit.resetTime) {
      const resetTime = new Date(rateLimit.resetTime).getTime();
      const interval = setInterval(() => {
        const now = Date.now();
        const remaining = Math.max(0, Math.ceil((resetTime - now) / 1000));
        setCountdown(remaining);
        if (remaining === 0) {
          clearInterval(interval);
        }
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [rateLimit]);

  const api = axios.create({
    baseURL: '/api',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  const fetchUserInfo = async () => {
    try {
      const res = await api.get('/auth/me');
      setUser(res.data.user);
    } catch (err) {
      console.error('Failed to fetch user info', err);
      if (err.response?.status === 401) {
        logout();
      }
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await axios.post('/api/auth/login', loginForm);
      setToken(res.data.token);
      localStorage.setItem('token', res.data.token);
      setUser(res.data.user);
      setSuccess('Login successful!');
      setLoginForm({ username: '', password: '' });
    } catch (err) {
      setError(err.response?.data?.error || 'Login failed');
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await axios.post('/api/auth/register', registerForm);
      setSuccess(`Registration successful! Your API Key: ${res.data.user.apiKey}`);
      setRegisterForm({ username: '', email: '', password: '', tier: 'standard' });
    } catch (err) {
      setError(err.response?.data?.error || 'Registration failed');
    }
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('token');
    setSuccess('Logged out successfully');
  };

  const makeRequest = async () => {
    setLoading(true);
    setError('');
    const startTime = Date.now();
    
    try {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await axios.get(selectedEndpoint, { headers });
      
      const duration = Date.now() - startTime;
      const rateLimitData = {
        limit: res.headers['x-ratelimit-limit'],
        remaining: res.headers['x-ratelimit-remaining'],
        resetTime: res.headers['x-ratelimit-reset'],
        retryAfter: res.headers['retry-after'],
      };
      
      setRateLimit(rateLimitData);
      
      const logEntry = {
        timestamp: new Date().toISOString(),
        endpoint: selectedEndpoint,
        status: res.status,
        duration,
        ...rateLimitData,
      };
      
      setRequestLog(prev => [logEntry, ...prev].slice(0, 50));
      setRequestHistory(prev => [...prev, {
        time: new Date().toLocaleTimeString(),
        remaining: parseInt(rateLimitData.remaining),
        limit: parseInt(rateLimitData.limit),
      }].slice(-20));
      
    } catch (err) {
      const duration = Date.now() - startTime;
      const rateLimitData = {
        limit: err.response?.headers['x-ratelimit-limit'],
        remaining: err.response?.headers['x-ratelimit-remaining'],
        resetTime: err.response?.headers['x-ratelimit-reset'],
        retryAfter: err.response?.headers['retry-after'],
      };
      
      setRateLimit(rateLimitData);
      setError(err.response?.data?.message || 'Request failed');
      
      const logEntry = {
        timestamp: new Date().toISOString(),
        endpoint: selectedEndpoint,
        status: err.response?.status || 0,
        duration,
        error: err.response?.data?.error,
        ...rateLimitData,
      };
      
      setRequestLog(prev => [logEntry, ...prev].slice(0, 50));
    } finally {
      setLoading(false);
    }
  };

  const makeBurstRequests = async () => {
    const count = 10;
    setLoading(true);
    setError('');
    
    for (let i = 0; i < count; i++) {
      await makeRequest();
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    setLoading(false);
  };

  const getProgressBarClass = () => {
    if (!rateLimit || !rateLimit.remaining || !rateLimit.limit) return '';
    const percentage = (rateLimit.remaining / rateLimit.limit) * 100;
    if (percentage < 20) return 'danger';
    if (percentage < 50) return 'warning';
    return '';
  };

  const getProgressPercentage = () => {
    if (!rateLimit || !rateLimit.remaining || !rateLimit.limit) return 100;
    return (rateLimit.remaining / rateLimit.limit) * 100;
  };

  return (
    <div className="app">
      <div className="container">
        <div className="header">
          <h1>🚦 Rate Limiter Dashboard</h1>
          <p className="subtitle">Test API rate limiting with real-time monitoring</p>
          {user && (
            <div className="user-info">
              <strong>{user.username}</strong> ({user.tier}) | API Key: {user.apiKey}
              <button onClick={logout} className="secondary" style={{ marginTop: '10px' }}>Logout</button>
            </div>
          )}
        </div>

        {!user && (
          <div className="grid">
            <div className="card auth-section">
              <h2>Login</h2>
              <form onSubmit={handleLogin}>
                <div className="form-group">
                  <label>Username</label>
                  <input
                    type="text"
                    value={loginForm.username}
                    onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Password</label>
                  <input
                    type="password"
                    value={loginForm.password}
                    onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                    required
                  />
                </div>
                <button type="submit">Login</button>
              </form>
            </div>

            <div className="card auth-section">
              <h2>Register</h2>
              <form onSubmit={handleRegister}>
                <div className="form-group">
                  <label>Username</label>
                  <input
                    type="text"
                    value={registerForm.username}
                    onChange={(e) => setRegisterForm({ ...registerForm, username: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Email</label>
                  <input
                    type="email"
                    value={registerForm.email}
                    onChange={(e) => setRegisterForm({ ...registerForm, email: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Password (min 8 chars)</label>
                  <input
                    type="password"
                    value={registerForm.password}
                    onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Tier</label>
                  <select
                    value={registerForm.tier}
                    onChange={(e) => setRegisterForm({ ...registerForm, tier: e.target.value })}
                  >
                    <option value="standard">Standard (100/min)</option>
                    <option value="premium">Premium (500/min)</option>
                  </select>
                </div>
                <button type="submit">Register</button>
              </form>
            </div>
          </div>
        )}

        {error && <div className="error">{error}</div>}
        {success && <div className="success">{success}</div>}

        <div className="grid">
          <div className="card">
            <h2>Test Endpoint</h2>
            <div className="form-group">
              <label>Select Endpoint</label>
              <select value={selectedEndpoint} onChange={(e) => setSelectedEndpoint(e.target.value)}>
                {endpoints.map(ep => (
                  <option key={ep.path} value={ep.path}>
                    {ep.method} {ep.path} - {ep.limit}
                  </option>
                ))}
              </select>
            </div>
            <div className="button-group">
              <button onClick={makeRequest} disabled={loading}>
                {loading ? 'Loading...' : 'Make Request'}
              </button>
              <button onClick={makeBurstRequests} disabled={loading} className="secondary">
                Burst (10 req)
              </button>
            </div>
          </div>

          {rateLimit && (
            <div className="card">
              <h2>Rate Limit Status</h2>
              <div className="metric">
                <div className="metric-value">{rateLimit.remaining || 0} / {rateLimit.limit || 0}</div>
                <div className="metric-label">Requests Remaining</div>
              </div>
              <div className="progress-bar">
                <div 
                  className={`progress-fill ${getProgressBarClass()}`}
                  style={{ width: `${getProgressPercentage()}%` }}
                />
              </div>
              {countdown > 0 && (
                <div className="countdown">
                  Reset in: {countdown}s
                </div>
              )}
            </div>
          )}
        </div>

        {requestHistory.length > 0 && (
          <div className="card">
            <h2>Rate Limit History</h2>
            <div className="chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={requestHistory}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="time" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="remaining" stroke="#3498db" name="Remaining" />
                  <Line type="monotone" dataKey="limit" stroke="#95a5a6" name="Limit" strokeDasharray="5 5" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        <div className="card">
          <h2>Request Log</h2>
          {requestLog.length === 0 ? (
            <p style={{ textAlign: 'center', color: '#7f8c8d', padding: '20px' }}>
              No requests yet. Make a request to see the log.
            </p>
          ) : (
            <div>
              {requestLog.map((log, i) => (
                <div key={i} className={`log-entry ${log.status === 429 ? 'blocked' : ''}`}>
                  <div className="log-time">{new Date(log.timestamp).toLocaleTimeString()}</div>
                  <div>
                    <strong>{log.endpoint}</strong> - 
                    <span className={`status-badge ${log.status === 200 ? 'status-success' : log.status === 429 ? 'status-error' : 'status-warning'}`}>
                      {log.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.85rem', marginTop: '5px' }}>
                    Duration: {log.duration}ms | Remaining: {log.remaining || 0}/{log.limit || 0}
                    {log.error && <span style={{ color: '#e74c3c' }}> | {log.error}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2>Available Endpoints</h2>
          <ul className="endpoints">
            {endpoints.map(ep => (
              <li key={ep.path}>
                <strong>{ep.method}</strong> {ep.path} - <em>{ep.limit}</em>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

export default App;
