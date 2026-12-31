"""Store only DPAPI-protected keys in the owner's assistant_settings row."""

import base64
import hashlib
import json

try:
    import win32crypt
except ImportError:
    win32crypt = None


class CredentialError(ValueError):
    """Stable UI reasons only. Exceptions must not contain a submitted key."""


def binding(scope, actor, name, profile):
    data = ["ShirOS model key v1", str(scope), str(actor), name, profile.provider, profile.endpoint]
    return hashlib.sha256(json.dumps(data).encode()).digest()


def protect(value, binding):
    if not win32crypt:
        raise CredentialError("key_storage_unavailable")
    secret = value.get_secret_value().strip()
    if not secret or len(secret) > 4096 or not all(32 < ord(c) < 127 for c in secret):
        raise CredentialError("invalid_key")
    try:
        blob = win32crypt.CryptProtectData(
            secret.encode("ascii"), "ShirOS Model API", binding, None, None, 1
        )
        return base64.b64encode(blob).decode("ascii")
    except Exception:
        raise CredentialError("key_storage_unavailable") from None


def unlock(credential):
    if not win32crypt:
        raise CredentialError("key_storage_unavailable")
    encoded, binding = credential
    try:
        _, key = win32crypt.CryptUnprotectData(
            base64.b64decode(encoded, validate=True), binding, None, None, 1
        )
        return key.decode("ascii")
    except Exception:
        raise CredentialError("key_unavailable") from None


def load_settings(saved, scope, actor):
    from shiros.ai_models import Settings

    data = dict(saved or {})
    keys = data.pop("_dpapi", {})
    result = Settings.model_validate(data)
    for name, blob in keys.items():
        profile = result.profiles[name]
        if profile.managed_local or profile.key_env:
            raise CredentialError("invalid_key_binding")
        profile._credential = (blob, binding(scope, actor, name, profile))
    return result


def store_settings(current, updated, changes, scope, actor):
    """Compose the whole row. The caller commits the ciphertext and config atomically."""
    if changes.keys() - updated.profiles.keys():
        raise CredentialError("unknown_key_profile")
    keys = {}
    for name, profile in updated.profiles.items():
        old = current.profiles.get(name)
        context = binding(scope, actor, name, profile)
        if name in changes:
            if changes[name] is None:
                continue
            if profile.managed_local or profile.key_env:
                raise CredentialError("conflicting_key")
            keys[name] = protect(changes[name], context)
        elif old and old._credential:
            blob, original = old._credential
            # Never silently forward a previously saved key to a new destination.
            if profile.managed_local or profile.key_env or original != context:
                raise CredentialError("clear_or_replace_key")
            keys[name] = blob
    row = updated.model_dump(mode="json")
    if keys:
        row["_dpapi"] = keys
    return json.dumps(row)


def provider_state(settings):
    from shiros.shircode_core import VERSION, executable

    return {
        "stored_keys": [k for k, p in settings.profiles.items() if p._credential],
        "key_storage": win32crypt is not None,
        "shircode_available": executable() is not None,
        "shircode_version": VERSION,
    }
