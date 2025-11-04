// Rate limiting policies per route and tier
export const rateLimitPolicies = {
  // User tier-based policies
  tiers: {
    admin: {
      limit: 1000,
      windowMs: 60000, // 1 minute
      burstLimit: 1500,
    },
    premium: {
      limit: 500,
      windowMs: 60000,
      burstLimit: 600,
    },
    standard: {
      limit: 100,
      windowMs: 60000,
      burstLimit: 120,
    },
    anonymous: {
      limit: 20,
      windowMs: 60000,
      burstLimit: 25,
    },
  },

  // Route-specific overrides
  routes: {
    '/api/health': {
      limit: 1000,
      windowMs: 60000,
      skipAuth: true,
    },
    '/api/auth/login': {
      limit: 5,
      windowMs: 60000,
      skipAuth: true,
      strategy: 'SLIDING_WINDOW',
    },
    '/api/auth/register': {
      limit: 3,
      windowMs: 300000, // 5 minutes
      skipAuth: true,
    },
    '/api/data/heavy': {
      limit: 10,
      windowMs: 60000,
      strategy: 'TOKEN_BUCKET',
      burstLimit: 15,
    },
    '/api/data/export': {
      limit: 5,
      windowMs: 300000, // 5 minutes
    },
    '/api/search': {
      limit: 50,
      windowMs: 60000,
    },
  },

  // IP-based global limits (DDoS protection)
  global: {
    perIp: {
      limit: 200,
      windowMs: 60000,
    },
  },

  // Exemptions (can be updated at runtime)
  exemptions: new Map(),
};

// Hot-reload support
export function updatePolicy(path, policy) {
  if (path.startsWith('tiers.')) {
    const tier = path.split('.')[1];
    rateLimitPolicies.tiers[tier] = { ...rateLimitPolicies.tiers[tier], ...policy };
  } else if (path.startsWith('routes.')) {
    const route = path.replace('routes.', '');
    rateLimitPolicies.routes[route] = { ...rateLimitPolicies.routes[route], ...policy };
  }
}

export function addExemption(identifier, expiresAt) {
  rateLimitPolicies.exemptions.set(identifier, {
    expiresAt: expiresAt || Date.now() + 3600000, // 1 hour default
  });
}

export function removeExemption(identifier) {
  rateLimitPolicies.exemptions.delete(identifier);
}

export function isExempt(identifier) {
  const exemption = rateLimitPolicies.exemptions.get(identifier);
  if (!exemption) return false;
  
  if (Date.now() > exemption.expiresAt) {
    rateLimitPolicies.exemptions.delete(identifier);
    return false;
  }
  
  return true;
}
