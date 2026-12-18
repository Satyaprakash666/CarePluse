import re
from flask import request, has_request_context

def clean_ip(ip: str) -> str:
    """Normalize IP string: strip IPv6 wrapper, brackets, whitespace, or port."""
    if not ip:
        return '127.0.0.1'
    ip = str(ip).strip().strip('"').strip("'")
    # Handle bracketed IPv6 like [::1]:1234
    if ip.startswith('['):
        ip = ip.split(']')[0].lstrip('[')
    # Handle IPv4-mapped IPv6 address like ::ffff:192.168.1.1 or ::ffff:127.0.0.1
    if ip.startswith('::ffff:'):
        ip = ip[7:]
    # Handle IPv6 loopback
    if ip == '::1':
        return '127.0.0.1'
    # Strip port if present in IPv4 (e.g. 192.168.1.1:51234)
    if ':' in ip and '.' in ip and not ip.startswith(':'):
        ip = ip.split(':')[0]
    return ip

def _is_loopback(ip: str) -> bool:
    c = clean_ip(ip)
    return c in ('', '127.0.0.1', '::1', 'localhost')

def get_client_ip() -> str:
    """
    Extract the real client IP address from the current Flask request context.

    Evaluates proxy, CDN, tunnel, and socket headers and prefers the first
    non-loopback IP address so multi-hop proxies/tunnels never mask real devices
    behind 127.0.0.1.
    """
    if not has_request_context():
        return '127.0.0.1'

    candidates = []

    # Priority proxy / CDN / tunnel headers
    for header_name in ('CF-Connecting-IP', 'True-Client-IP', 'X-Original-Forwarded-For', 'X-Real-IP', 'X-Client-IP', 'X-Forwarded-For'):
        val = request.headers.get(header_name)
        if val:
            for part in val.split(','):
                cleaned = clean_ip(part)
                if cleaned:
                    candidates.append(cleaned)

    # RFC 7239 Forwarded header (e.g. "for=192.0.2.60;proto=https")
    forwarded_hdr = request.headers.get('Forwarded')
    if forwarded_hdr:
        match = re.search(r'for="?\[?([^;\]," ]+)', forwarded_hdr, re.IGNORECASE)
        if match:
            candidates.append(clean_ip(match.group(1)))

    # Direct socket / WSGI ProxyFix address
    if request.remote_addr:
        candidates.append(clean_ip(request.remote_addr))

    for ip in candidates:
        if not _is_loopback(ip):
            return ip

    return candidates[0] if candidates else '127.0.0.1'
