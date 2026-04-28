#!/bin/bash
pkill -f "node.*index.js" 2>/dev/null
sleep 1
cd /root/.openclaw/workspace/ops-platform/server
JWT_SECRET=ops-platform-jwt-secret-change-in-production node index.js
