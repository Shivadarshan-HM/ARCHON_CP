"""Verify frontend Supabase configuration and check Supabase Auth."""
from pathlib import Path
import json
import urllib.request
import urllib.error

def check_env():
    env_file = Path('d:/ARCHON_CP/frontend/.env.local')
    if not env_file.exists():
        env_file = Path('d:/ARCHON_CP/frontend/.env')

    content = env_file.read_text(encoding='utf-8')
    url_val = ''
    key_val = ''
    for line in content.splitlines():
        line = line.strip()
        if line.startswith('VITE_SUPABASE_URL='):
            url_val = line.split('=', 1)[1].strip().strip('"\'')
        elif line.startswith('VITE_SUPABASE_PUBLISHABLE_KEY='):
            key_val = line.split('=', 1)[1].strip().strip('"\'')

    print("=== ENVIRONMENT CHECK ===")
    print(f"File: {env_file.name}")
    print(f"VITE_SUPABASE_URL: valid HTTPS = {url_val.startswith('https://')}, Host = {url_val.split('//')[-1].split('/')[0] if url_val else 'None'}")
    print(f"VITE_SUPABASE_PUBLISHABLE_KEY: present = {bool(key_val)}, length = {len(key_val)}, prefix = {key_val[:12] if len(key_val) >= 12 else 'short'}...")
    return url_val, key_val

def test_supabase_auth_api(url, apikey):
    print("\n=== SUPABASE AUTH API REACHABILITY ===")
    headers = {
        "apikey": apikey,
        "Authorization": f"Bearer {apikey}",
        "Content-Type": "application/json"
    }
    # Test checking settings or health of auth endpoint
    auth_url = f"{url.rstrip('/')}/auth/v1/settings"
    req = urllib.request.Request(auth_url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            print("Supabase Auth API Status: REACHABLE")
            print(f"External providers: {list(data.get('external', {}).keys())}")
            print(f"Disable signup: {data.get('disable_signup', False)}")
            print(f"Mailer autoconfirm: {data.get('mailer_autoconfirm', False)}")
    except urllib.error.HTTPError as e:
        print(f"Supabase Auth Settings HTTP {e.code}: {e.read().decode('utf-8')}")
    except Exception as e:
        print(f"Supabase Auth Settings Error: {e}")

if __name__ == '__main__':
    url, key = check_env()
    if url and key:
        test_supabase_auth_api(url, key)
