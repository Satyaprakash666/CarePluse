from werkzeug.security import generate_password_hash, check_password_hash

def hash_password(password: str) -> str:
    """Hash password using Werkzeug's secure salted PBKDF2/scrypt implementation."""
    return generate_password_hash(password)

def check_password(password: str, hashed: str) -> bool:
    """Verify password against hashed value."""
    if not password or not hashed:
        return False
    return check_password_hash(hashed, password)
