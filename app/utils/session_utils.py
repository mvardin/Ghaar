"""Shared helpers for session IP classification, destination intelligence, and noise filtering."""
import ipaddress
import json
from typing import Dict, List, Optional, Tuple

from sqlalchemy import and_, or_

from config import SESSION_MIN_TRAFFIC_BYTES

_DNS_HOSTS = {
    "one.one.one.one",
    "1.1.1.1",
    "1.0.0.1",
    "8.8.8.8",
    "8.8.4.4",
    "9.9.9.9",
    "149.112.112.112",
    "dns.google",
    "dns.quad9.net",
    "cloudflare-dns.com",
    "mozilla.cloudflare-dns.com",
    "dns.adguard.com",
    "dns.adguard-dns.com",
    "dns.nextdns.io",
    "2606:4700:4700::1111",
    "2606:4700:4700::1001",
    "2001:4860:4860::8888",
    "2001:4860:4860::8844",
}

_NOISE_PORTS = {53, 853, 123}

_NOISE_HOST_SUBSTRINGS = (
    "time.apple.com",
    "time.google.com",
    "time.windows.com",
    "pool.ntp.org",
    "ocsp.",
    "crl.",
    "captive.apple.com",
    "connectivitycheck.",
)

# Multi-part public suffixes for clean root domain extraction
_SECOND_LEVEL_TLDS = {
    "co.uk",
    "org.uk",
    "ac.uk",
    "co.ir",
    "ac.ir",
    "org.ir",
    "gov.ir",
    "net.ir",
    "com.au",
    "com.tr",
    "com.br",
    "co.jp",
    "co.kr",
    "com.cn",
    "com.sg",
    "co.in",
}

# (service_name, group, is_infrastructure, domain_needles)
# Order matters: more specific apps (e.g. YouTube, Gemini, Instagram, WhatsApp)
# must appear before broader parent platforms (Google, Meta).
_DOMAIN_SERVICES_CATALOG: Tuple[Tuple[str, str, bool, Tuple[str, ...]], ...] = (
    # Messaging
    ("WhatsApp", "messaging", False, ("whatsapp.net", "whatsapp.com", "wa.me")),
    ("Telegram", "messaging", False, ("telegram", "t.me", "telesco.pe", "tdesktop", "cdn-telegram")),
    ("Discord", "messaging", False, ("discord.com", "discord.gg", "discordapp", "discord.media")),
    ("Bale", "messaging", False, ("ble.ir", "bale.ai")),
    ("Eitaa", "messaging", False, ("eitaa.com", "eitaa.ir")),
    ("Rubika", "messaging", False, ("rubika.ir", "iranlms.ir")),
    ("Signal", "messaging", False, ("signal.org", "whispersystems.org")),
    ("Slack", "messaging", False, ("slack.com", "slack-edge.com")),
    ("Zoom", "messaging", False, ("zoom.us", "zoom.com")),
    # Social
    ("Instagram", "social", False, ("instagram.com", "cdninstagram.com", "igcdn.com", "instagr.am")),
    ("Threads", "social", False, ("threads.net", "threads.com")),
    ("Meta", "social", False, ("facebook.com", "fbcdn.net", "fbsbx.com", "meta.com", "messenger.com", "fb.com")),
    ("X / Twitter", "social", False, ("twitter.com", "x.com", "twimg.com", "t.co")),
    ("TikTok", "social", False, ("tiktok.com", "tiktokcdn", "tiktokv.com", "byteoversea", "musical.ly")),
    ("Snapchat", "social", False, ("snapchat.com", "sc-cdn.net", "snapkit.com")),
    ("Reddit", "social", False, ("reddit.com", "redd.it", "redditmedia.com", "redditstatic.com")),
    ("LinkedIn", "social", False, ("linkedin.com", "licdn.com")),
    ("Pinterest", "social", False, ("pinterest.com", "pinimg.com")),
    # Video & Music
    ("YouTube", "media", False, ("youtube.com", "ytimg.com", "googlevideo.com", "youtu.be", "youtubei.googleapis.com")),
    ("Spotify", "media", False, ("spotify.com", "scdn.co", "spotifycdn.com")),
    ("Netflix", "media", False, ("netflix.com", "nflxvideo.net", "nflxso.net", "nflximg.net")),
    ("Twitch", "media", False, ("twitch.tv", "ttvnw.net", "jtvnw.net")),
    ("SoundCloud", "media", False, ("soundcloud.com", "sndcdn.com")),
    ("Aparat", "media", False, ("aparat.com", "sabaidea.com")),
    # AI & Dev
    ("OpenAI", "ai_dev", False, ("openai.com", "chatgpt.com", "oaiusercontent.com", "oaistatic.com")),
    ("Claude", "ai_dev", False, ("claude.ai", "anthropic.com")),
    ("Gemini", "ai_dev", False, ("gemini.google.com", "generativelanguage.googleapis.com", "aistudio.google.com")),
    ("GitHub", "ai_dev", False, ("github.com", "githubusercontent.com", "githubassets.com", "github.io")),
    ("GitLab", "ai_dev", False, ("gitlab.com", "gitlab.io")),
    ("Stack Overflow", "ai_dev", False, ("stackoverflow.com", "stackexchange.com", "sstatic.net")),
    ("Cursor", "ai_dev", False, ("cursor.sh", "cursor.com")),
    ("Docker", "ai_dev", False, ("docker.com", "docker.io")),
    # Finance & Shopping
    ("TradingView", "finance", False, ("tradingview.com",)),
    ("Binance", "finance", False, ("binance.com", "binance.me", "bnbstatic.com")),
    ("CoinMarketCap", "finance", False, ("coinmarketcap.com",)),
    ("Digikala", "finance", False, ("digikala.com",)),
    ("Divar", "finance", False, ("divar.ir", "divarcdn.com")),
    ("Snapp", "finance", False, ("snapp.ir", "snapp.cab", "snappfood.ir")),
    # Gaming
    ("Steam", "gaming", False, ("steampowered.com", "steamstatic.com", "steamcommunity.com", "steamcontent.com")),
    ("PlayStation", "gaming", False, ("playstation.com", "playstation.net", "sonyentertainmentnetwork.com")),
    ("Epic Games", "gaming", False, ("epicgames.com", "unrealengine.com")),
    ("Riot Games", "gaming", False, ("riotgames.com", "riotcdn.net", "leagueoflegends.com")),
    ("Supercell", "gaming", False, ("supercell.com", "clashofclans.com", "brawlstars")),
    # Infrastructure / Ads (before Google/Amazon broad match)
    ("Google Ads", "infra", True, ("doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com")),
    ("Cloudflare", "infra", True, ("cloudflare.com", "cloudflare-dns.com", "cloudflareinsights.com", "one.one.one.one")),
    ("AWS", "infra", True, ("amazonaws.com", "cloudfront.net", "awsstatic.com")),
    ("Fastly", "infra", True, ("fastly.net", "fastlylb.net")),
    ("Akamai", "infra", True, ("akamaiedge.net", "akamaitechnologies.com", "akamaihd.net", "edgesuite.net")),
    ("DNS", "infra", True, ("dns.google", "dns.quad9", "dns.adguard", "dns.nextdns", "doh.", "dot.")),
    # Broad Platforms
    ("Apple", "platform", False, ("apple.com", "icloud.com", "mzstatic.com", "cdn-apple.com", "aaplimg.com", "push.apple")),
    ("Google", "platform", False, ("google.com", "gstatic.com", "googleapis.com", "gvt1.com", "gvt2.com", "ggpht.com", "googleusercontent.com", "google.co")),
    ("Microsoft", "platform", False, ("microsoft.com", "live.com", "office.com", "office365.com", "windowsupdate.com", "bing.com", "msn.com", "azure.com", "msedge.net")),
    ("Amazon", "platform", False, ("amazon.com", "media-amazon.com", "ssl-images-amazon.com")),
    ("Wikipedia", "platform", False, ("wikipedia.org", "wikimedia.org")),
)

_SERVICE_META: Dict[str, Tuple[str, bool]] = {
    name: (group, is_infra)
    for name, group, is_infra, _ in _DOMAIN_SERVICES_CATALOG
}

_IP_NETWORK_SERVICES: Tuple[Tuple[str, Tuple[ipaddress._BaseNetwork, ...]], ...] = (
    (
        "Apple",
        (ipaddress.ip_network("17.0.0.0/8"),),
    ),
    (
        "Meta",
        (
            ipaddress.ip_network("2a03:2880::/29"),
            ipaddress.ip_network("57.144.0.0/14"),
            ipaddress.ip_network("157.240.0.0/16"),
            ipaddress.ip_network("31.13.24.0/21"),
            ipaddress.ip_network("31.13.64.0/18"),
            ipaddress.ip_network("185.60.216.0/22"),
        ),
    ),
    (
        "Telegram",
        (
            ipaddress.ip_network("91.108.0.0/16"),
            ipaddress.ip_network("149.154.160.0/20"),
            ipaddress.ip_network("2001:b28:f23c::/46"),
            ipaddress.ip_network("2001:67c:4e8::/48"),
        ),
    ),
    (
        "Google",
        (
            ipaddress.ip_network("142.250.0.0/15"),
            ipaddress.ip_network("172.217.0.0/16"),
            ipaddress.ip_network("216.58.192.0/19"),
            ipaddress.ip_network("2a00:1450::/32"),
        ),
    ),
    (
        "Cloudflare",
        (
            ipaddress.ip_network("1.1.1.0/24"),
            ipaddress.ip_network("1.0.0.0/24"),
            ipaddress.ip_network("104.16.0.0/12"),
            ipaddress.ip_network("172.64.0.0/13"),
            ipaddress.ip_network("2606:4700::/32"),
        ),
    ),
    (
        "AWS",
        (
            ipaddress.ip_network("3.0.0.0/8"),
            ipaddress.ip_network("13.32.0.0/15"),
            ipaddress.ip_network("18.128.0.0/9"),
            ipaddress.ip_network("52.0.0.0/11"),
            ipaddress.ip_network("54.64.0.0/11"),
        ),
    ),
)


def is_loopback_ip(ip_value: Optional[str]) -> bool:
    """Return True if ip_value represents a loopback/local tunnel address."""
    if not ip_value:
        return False
    raw = ip_value.strip().lower()
    if raw in ("localhost", "127.0.0.1", "::1"):
        return True
    if raw.startswith("[") and raw.endswith("]"):
        raw = raw[1:-1]
    try:
        addr = ipaddress.ip_address(raw)
        if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
            return addr.ipv4_mapped.is_loopback
        return addr.is_loopback
    except ValueError:
        return False


def normalize_client_ip(ip_value: Optional[str]) -> Optional[str]:
    """Return a clean non-loopback client IP string, or None for empty/loopback/local tunnel IPs."""
    if not ip_value:
        return None
    raw = ip_value.strip()
    if not raw or raw == "-":
        return None
    if raw.startswith("[") and raw.endswith("]"):
        raw = raw[1:-1]
    if is_loopback_ip(raw):
        return None
    try:
        addr = ipaddress.ip_address(raw)
        if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
            if addr.ipv4_mapped.is_loopback:
                return None
            return str(addr.ipv4_mapped)
        return str(addr)
    except ValueError:
        return raw


def split_destination(destination: Optional[str]) -> Tuple[str, Optional[int]]:
    """Split a destination like 'example.com:443' or '[::1]:443' into (host, port)."""
    if not destination:
        return "", None
    value = destination.strip()
    if not value:
        return "", None

    host = value
    port: Optional[int] = None
    if value.startswith("["):
        closing = value.find("]")
        if closing != -1:
            host = value[1:closing]
            rest = value[closing + 1 :]
            if rest.startswith(":") and rest[1:].isdigit():
                port = int(rest[1:])
    elif value.count(":") == 1:
        maybe_host, maybe_port = value.rsplit(":", 1)
        if maybe_port.isdigit():
            host = maybe_host
            port = int(maybe_port)

    return host.strip().lower(), port


def normalize_host(destination: Optional[str]) -> str:
    """Return normalized host (without port or IPv6 brackets)."""
    host, _ = split_destination(destination)
    return host


def is_ip_literal(host: str) -> bool:
    if not host:
        return False
    try:
        ipaddress.ip_address(host)
        return True
    except ValueError:
        return False


def extract_root_domain(host: str) -> Optional[str]:
    """Extract clean root domain (e.g. 'm.bbc.co.uk' -> 'bbc.co.uk', 'api.example.com' -> 'example.com')."""
    if not host or host == "-" or is_ip_literal(host):
        return None
    cleaned = host.strip(".").lower()
    parts = [p for p in cleaned.split(".") if p]
    if len(parts) < 2:
        return None
    last_two = ".".join(parts[-2:])
    if last_two in _SECOND_LEVEL_TLDS and len(parts) >= 3:
        return ".".join(parts[-3:])
    return last_two


def is_noise_destination(destination: Optional[str]) -> bool:
    """Return True for DNS/DoH/DoT/NTP/local-only background destinations."""
    host, port = split_destination(destination)
    if not host:
        return True
    if port in _NOISE_PORTS:
        return True
    if host in _DNS_HOSTS:
        return True
    if any(token in host for token in _NOISE_HOST_SUBSTRINGS):
        return True
    try:
        addr = ipaddress.ip_address(host)
        if addr.is_loopback or addr.is_private or addr.is_link_local:
            return True
    except ValueError:
        pass
    return False


def identify_service(destination: Optional[str]) -> Optional[str]:
    """Identify a human-friendly service/provider name for a domain or raw IP."""
    host, port = split_destination(destination)
    if not host or host == "-":
        return None

    if host in _DNS_HOSTS or port in (53, 853):
        return "DNS"

    if is_ip_literal(host):
        try:
            addr = ipaddress.ip_address(host)
            for service_name, networks in _IP_NETWORK_SERVICES:
                for net in networks:
                    if addr.version == net.version and addr in net:
                        return service_name
        except ValueError:
            pass
        return None

    for service_name, _group, _is_infra, needles in _DOMAIN_SERVICES_CATALOG:
        if any(needle in host for needle in needles):
            return service_name
    return None


def classify_destination(destination: Optional[str]) -> dict:
    """Classify a destination into a named app/service, independent website, or infrastructure bucket."""
    host, _port = split_destination(destination)
    service = identify_service(destination)
    if service:
        group, is_infra = _SERVICE_META.get(service, ("platform", False))
        return {
            "name": service,
            "group": group,
            "kind": "infra" if is_infra else "app",
            "is_infrastructure": is_infra,
            "host": host or "-",
        }

    root_domain = extract_root_domain(host)
    if root_domain and not is_noise_destination(destination):
        return {
            "name": root_domain,
            "group": "web",
            "kind": "website",
            "is_infrastructure": False,
            "host": host,
        }

    return {
        "name": "Other",
        "group": "infra",
        "kind": "infra",
        "is_infrastructure": True,
        "host": host or "-",
    }


def destination_priority(destination: Optional[str]) -> int:
    """Higher score = better representative destination for a user session."""
    host, _ = split_destination(destination)
    if not host:
        return -1
    if is_noise_destination(destination):
        return 0
    if not is_ip_literal(host):
        return 3
    if identify_service(host) is not None:
        return 2
    return 1


def build_destinations_payload(
    counts: Dict[str, int],
    max_items: int = 8,
) -> Tuple[Optional[str], Optional[str]]:
    """Build (primary_destination, json_destinations) from a host->count mapping."""
    if not counts:
        return None, None

    ranked = sorted(
        counts.items(),
        key=lambda item: (destination_priority(item[0]), item[1], item[0]),
        reverse=True,
    )
    items = []
    for host, count in ranked[:max_items]:
        if not host:
            continue
        items.append(
            {
                "host": host[:256],
                "service": identify_service(host),
                "count": int(count),
            }
        )

    if not items:
        return None, None

    primary = items[0]["host"]
    return primary, json.dumps(items, ensure_ascii=False, separators=(",", ":"))


def parse_destinations_json(
    raw_json: Optional[str],
    fallback_destination: Optional[str] = None,
) -> List[dict]:
    """Decode stored session destinations JSON, falling back to single destination."""
    items: List[dict] = []
    if raw_json:
        try:
            decoded = json.loads(raw_json)
            if isinstance(decoded, list):
                for entry in decoded:
                    if isinstance(entry, dict) and entry.get("host"):
                        host = normalize_host(str(entry["host"]))
                        if not host:
                            continue
                        items.append(
                            {
                                "host": host,
                                "service": identify_service(host) or entry.get("service"),
                                "count": max(1, int(entry.get("count") or 1)),
                            }
                        )
        except Exception:
            items = []

    if not items and fallback_destination:
        host = normalize_host(fallback_destination)
        if host:
            items.append(
                {
                    "host": host,
                    "service": identify_service(fallback_destination),
                    "count": 1,
                }
            )

    items.sort(
        key=lambda item: (destination_priority(item["host"]), item["count"]),
        reverse=True,
    )
    return items


def is_noise_session_clause(model):
    """SQLAlchemy boolean clause matching ghost/noise sessions (0s, <1KB, empty metadata)."""
    return and_(
        model.is_online.is_(False),
        or_(model.duration_seconds.is_(None), model.duration_seconds <= 0),
        model.used_traffic < SESSION_MIN_TRAFFIC_BYTES,
        model.ip_address.is_(None),
        model.inbound_tag.is_(None),
        model.destination.is_(None),
    )


def is_noise_session_obj(session) -> bool:
    """In-memory check matching is_noise_session_clause."""
    return (
        not bool(session.is_online)
        and (session.duration_seconds is None or session.duration_seconds <= 0)
        and (session.used_traffic or 0) < SESSION_MIN_TRAFFIC_BYTES
        and not session.ip_address
        and not session.inbound_tag
        and not session.destination
    )
