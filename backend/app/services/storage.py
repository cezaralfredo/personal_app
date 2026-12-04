import os
import pathlib
import re
import uuid
from typing import Any

import boto3
from botocore.config import Config

from app.core.config import get_settings

UPLOADS_ROOT = pathlib.Path(os.environ.get("UPLOADS_DIR", "./uploads")).resolve()


def sanitize_filename(filename: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", filename.strip())
    return cleaned or "video.mp4"


def normalize_video_input(
    video_url: str | None,
    explicit_provider: str | None = None,
) -> tuple[str | None, str]:
    """
    Normaliza automaticamente links comuns que um personal leigo cola:
    - youtube.com/watch?v=ID, youtu.be/ID, youtube.com/shorts/ID -> youtube.com/embed/ID
    - vimeo.com/ID -> player.vimeo.com/video/ID
    - /uploads/... ou .mp4 direto -> r2_upload / external
    """
    if not video_url or not video_url.strip():
        return None, explicit_provider or "external"

    raw = video_url.strip()

    # YouTube watch / youtu.be / shorts / embed
    yt_match = re.search(
        r"(?:youtube\.com/(?:watch\?v=|embed/|shorts/)|youtu\.be/)([A-Za-z0-9_-]{6,})",
        raw,
    )
    if yt_match:
        vid = yt_match.group(1)
        return f"https://www.youtube.com/embed/{vid}", "youtube"

    # Vimeo
    vimeo_match = re.search(r"vimeo\.com/(?:video/)?(\d+)", raw)
    if vimeo_match:
        vid = vimeo_match.group(1)
        return f"https://player.vimeo.com/video/{vid}", "vimeo"

    if raw.startswith("/uploads/"):
        return raw, "r2_upload"

    return raw, explicit_provider or "external"


def save_uploaded_video_bytes(
    *,
    tenant_id: str,
    filename: str,
    content: bytes,
) -> dict[str, str]:
    safe_name = sanitize_filename(filename)
    rel_dir = pathlib.Path("tenants") / tenant_id / "videos"
    dest_dir = UPLOADS_ROOT / rel_dir
    dest_dir.mkdir(parents=True, exist_ok=True)

    stored_name = f"{uuid.uuid4().hex[:12]}_{safe_name}"
    dest_path = dest_dir / stored_name
    dest_path.write_bytes(content)

    public_path = f"/uploads/tenants/{tenant_id}/videos/{stored_name}"
    return {
        "video_url": public_path,
        "video_provider": "r2_upload",
    }


def generate_video_upload_url(
    *,
    tenant_id: str,
    filename: str,
    content_type: str = "video/mp4",
    expires_in: int = 900,
) -> dict[str, Any]:
    settings = get_settings()
    safe_name = sanitize_filename(filename)
    object_key = f"tenants/{tenant_id}/videos/{uuid.uuid4().hex}_{safe_name}"

    if settings.s3_endpoint_url and settings.s3_access_key_id and settings.s3_secret_access_key:
        s3_client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            aws_access_key_id=settings.s3_access_key_id,
            aws_secret_access_key=settings.s3_secret_access_key,
            config=Config(signature_version="s3v4"),
            region_name="auto",
        )
        upload_url = s3_client.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": settings.s3_bucket_name,
                "Key": object_key,
                "ContentType": content_type,
            },
            ExpiresIn=expires_in,
        )
        public_url = f"{settings.s3_public_base_url.rstrip('/')}/{object_key}"
        return {
            "upload_url": upload_url,
            "public_video_url": public_url,
            "object_key": object_key,
            "mode": "r2_presigned",
        }

    return {
        "upload_url": f"{settings.public_base_url.rstrip('/')}/dev-upload/{object_key}",
        "public_video_url": f"{settings.s3_public_base_url.rstrip('/')}/{object_key}",
        "object_key": object_key,
        "mode": "dev_placeholder",
    }
