import re
import uuid
from typing import Any

import boto3
from botocore.config import Config

from app.core.config import get_settings


def sanitize_filename(filename: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", filename.strip())
    return cleaned or "video.mp4"


def generate_video_upload_url(
    *,
    tenant_id: str,
    filename: str,
    content_type: str = "video/mp4",
    expires_in: int = 900,
) -> dict[str, Any]:
    """
    Gera uma Presigned URL S3/Cloudflare R2 isolada por tenant (`tenants/{tenant_id}/videos/...`)
    para que o upload do vídeo vá direto do navegador/app ao Object Storage sem sobrecarregar a API Python.
    """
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

    # Fallback local de desenvolvimento quando credenciais R2/S3 ainda não estão configuradas
    return {
        "upload_url": f"{settings.public_base_url.rstrip('/')}/dev-upload/{object_key}",
        "public_video_url": f"{settings.s3_public_base_url.rstrip('/')}/{object_key}",
        "object_key": object_key,
        "mode": "dev_placeholder",
    }
