module.exports = {
  apps: [
    {
      name: 'jayzee-signal-ai',
      script: 'server.ts',
      interpreter: 'tsx',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        SIGNAL_WORKER_ENABLED: 'true',
      },
    },
  ],
};
