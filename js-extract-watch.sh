#!/bin/bash
# JS Extract Monitor - Watches js/extracted/ for new modules and validates them
WATCH_DIR="/root/.openclaw/workspace/ops-platform/js/extracted"
REPORT_FILE="/root/.openclaw/workspace/ops-platform/JS-VERIFICATION.md"
INDEX_HTML="/root/.openclaw/workspace/ops-platform/index.html"
KNOWN_FILES="/tmp/js-extract-known.txt"

# Track known files
> "$KNOWN_FILES" 2>/dev/null || true

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
}

validate_module() {
    local file="$1"
    local filename=$(basename "$file")
    local ext_dir=$(dirname "$file")
    
    log "Validating module: $filename"
    
    # 1. Syntax check
    if node --check "$file" 2>/dev/null; then
        local syntax_result="✅ PASS"
        local syntax_status="OK"
    else
        local syntax_result="❌ FAIL"
        local syntax_status="SYNTAX_ERROR"
        node --check "$file" 2>&1 | head -5
    fi
    
    # 2. Check for undefined function references
    # Extract all function calls from the file
    local calls=$(grep -oP '(?<![.\$a-zA-Z0-9_])[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\()' "$file" 2>/dev/null | sort -u || true)
    local missing_deps=""
    local deps_status="OK"
    
    # Check against all extracted modules and original index.html
    for func in $calls; do
        # Skip common built-ins and DOM APIs
        case "$func" in
            alert|console|document|window|fetch|setInterval|setTimeout|prompt|confirm|JSON|Object|Array|String|Number|Boolean|Math|Date|document|getElementById|querySelector|querySelectorAll|addEventListener|removeEventListener|appendChild|removeChild|createElement|getAttribute|setAttribute|classList|innerHTML|innerText|textContent|value|src|href|style|display|checked|disabled|enabled) continue ;;
        esac
        
        # Check if function is defined in any known module
        if ! grep -rq "function $func\|const $func\|let $func\|var $func\|^$func\s*=" "$ext_dir"/*.js 2>/dev/null && \
           ! grep -rq "function $func\|const $func\|let $func\|var $func\|^$func\s*=" /root/.openclaw/workspace/ops-platform/js/*.js 2>/dev/null; then
            # Check if it's in the original index.html
            if ! grep -q "function $func" "$INDEX_HTML" 2>/dev/null; then
                missing_deps="$missing_deps $func"
                deps_status="MISSING_DEPS"
            fi
        fi
    done
    
    # 3. Test page load if server is running
    local page_status="N/A"
    if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 2>/dev/null | grep -q "200"; then
        page_status="✅ Server OK"
    else
        page_status="⚠️ Server not responding"
    fi
    
    # Output results
    echo "=== MODULE: $filename ==="
    echo "Syntax: $syntax_result"
    echo "Dependencies: $deps_status"
    if [ -n "$missing_deps" ]; then
        echo "Missing: $missing_deps"
    fi
    echo "Server: $page_status"
    echo "---"
    
    # Update report file
    update_report "$filename" "$syntax_status" "$deps_status" "$missing_deps"
}

update_report() {
    local filename="$1"
    local syntax="$2"
    local deps="$3"
    local missing="$4"
    
    # Simple append to report (will be overwritten by full report regeneration)
    echo "[$(date)] $filename | syntax=$syntax | deps=$deps | missing=$missing" >> /tmp/js-verify-log.txt
}

# Main monitoring loop
log "Starting JS Extract Monitor for $WATCH_DIR"
log "Press Ctrl+C to stop"

while true; do
    sleep 5
    
    # Check for new files
    shopt -s nullglob
    for file in "$WATCH_DIR"/*.js; do
        if [ -f "$file" ]; then
            filename=$(basename "$file")
            if ! grep -q "^$filename$" "$KNOWN_FILES" 2>/dev/null; then
                echo "$filename" >> "$KNOWN_FILES"
                validate_module "$file"
            fi
        fi
    done
    shopt -u nullglob
done
