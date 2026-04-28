#!/bin/bash
cd /root/.openclaw/workspace/ops-platform/server
JWT_SECRET=ops-platform-jwt-secret-change-in-production node index.js
