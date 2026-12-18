"""
CarePluse MongoDB File Storage Service.
Stores uploaded medical documents, lab results, and patient photos in MongoDB (GridFS),
while storing reference metadata in SQL (MySQL Attachment model).
"""
import os
import uuid
import logging
import certifi
from typing import Optional, Tuple, Dict, Any
from datetime import datetime, timezone
import gridfs
from bson import ObjectId
from pymongo import MongoClient
from pymongo.errors import PyMongoError, ServerSelectionTimeoutError

from backend.config import Config

logger = logging.getLogger(__name__)

_mongo_client: Optional[MongoClient] = None
_local_fallback_store: Dict[str, Dict[str, Any]] = {}

def get_mongo_client() -> Optional[MongoClient]:
    """Retrieves or creates a singleton MongoClient."""
    global _mongo_client
    if _mongo_client is not None:
        return _mongo_client

    mongo_uri = getattr(Config, 'MONGO_URI', None) or os.getenv('MONGO_URI')
    if not mongo_uri:
        logger.warning("MONGO_URI not configured. Operating in fallback storage mode.")
        return None

    try:
        # Use certifi for verified TLS/SSL CA certificates
        client = MongoClient(
            mongo_uri,
            tlsCAFile=certifi.where(),
            serverSelectionTimeoutMS=4000,
            connectTimeoutMS=4000
        )
        # Test connection ping
        client.admin.command('ping')
        _mongo_client = client
        logger.info("Successfully connected to MongoDB Atlas.")
        return _mongo_client
    except Exception as e:
        logger.warning(f"Could not connect to MongoDB Atlas ({e}). Using local fallback store.")
        return None

def get_mongo_db():
    """Gets the target MongoDB database."""
    client = get_mongo_client()
    if client is None:
        return None
    db_name = getattr(Config, 'MONGO_DB_NAME', 'carepluse_files')
    return client[db_name]

def get_gridfs() -> Optional[gridfs.GridFS]:
    """Gets GridFS instance on target database."""
    db = get_mongo_db()
    if db is None:
        return None
    return gridfs.GridFS(db)

def store_file(
    filename: str,
    content_type: str,
    file_bytes: bytes,
    metadata: Optional[Dict[str, Any]] = None
) -> str:
    """
    Stores a file in MongoDB GridFS.
    Falls back to memory/local store if MongoDB is offline or in mock test mode.
    Returns file_id as a string reference.
    """
    meta = metadata or {}
    meta_dict = {
        "filename": filename,
        "content_type": content_type,
        "size_bytes": len(file_bytes),
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
        **meta
    }

    fs = get_gridfs()
    if fs is not None:
        try:
            grid_file_id = fs.put(
                file_bytes,
                filename=filename,
                content_type=content_type,
                metadata=meta_dict
            )
            file_id_str = str(grid_file_id)
            logger.info(f"File '{filename}' stored in MongoDB GridFS with id: {file_id_str}")
            return file_id_str
        except Exception as err:
            logger.warning(f"GridFS put failed: {err}. Falling back to memory store.")

    # Fallback storage for offline/testing environments
    fallback_id = str(uuid.uuid4())
    _local_fallback_store[fallback_id] = {
        "filename": filename,
        "content_type": content_type,
        "data": file_bytes,
        "metadata": meta_dict
    }
    return fallback_id

def get_file(file_id: str) -> Optional[Tuple[bytes, str, str]]:
    """
    Retrieves file from MongoDB GridFS by ID.
    Returns (file_bytes, content_type, filename) or None.
    """
    if not file_id:
        return None

    # Check MongoDB GridFS first
    fs = get_gridfs()
    if fs is not None:
        try:
            if ObjectId.is_valid(file_id):
                grid_out = fs.get(ObjectId(file_id))
                return grid_out.read(), grid_out.content_type or "application/octet-stream", grid_out.filename or "document"
            else:
                # Search by custom string or metadata
                grid_out = fs.find_one({"_id": file_id}) or fs.find_one({"filename": file_id})
                if grid_out:
                    return grid_out.read(), grid_out.content_type or "application/octet-stream", grid_out.filename or "document"
        except Exception as err:
            logger.warning(f"GridFS get error for id {file_id}: {err}")

    # Check fallback store
    if file_id in _local_fallback_store:
        record = _local_fallback_store[file_id]
        return record["data"], record.get("content_type", "application/octet-stream"), record.get("filename", "document")

    return None

def delete_file(file_id: str) -> bool:
    """Deletes file from MongoDB GridFS or fallback store."""
    if not file_id:
        return False

    fs = get_gridfs()
    if fs is not None and ObjectId.is_valid(file_id):
        try:
            fs.delete(ObjectId(file_id))
            return True
        except Exception:
            pass

    if file_id in _local_fallback_store:
        del _local_fallback_store[file_id]
        return True

    return False
