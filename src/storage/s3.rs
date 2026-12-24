use super::{ConnectionTestResult, StorageBackend, StorageConfig, UploadedRemote, sanitize_filename, sanitize_folder_name};
use anyhow::{Result, anyhow};
use async_trait::async_trait;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};
use std::path::Path;

type HmacSha256 = Hmac<Sha256>;

pub struct S3Storage {
    client: reqwest::Client,
    endpoint: String,
    bucket: String,
    region: String,
    access_key: String,
    secret_key: String,
    prefix: String,
    force_path_style: bool,
}

impl S3Storage {
    pub fn new(config: StorageConfig) -> Result<Self> {
        let StorageConfig::S3 {
            endpoint,
            bucket,
            region,
            access_key,
            secret_key,
            prefix,
            force_path_style,
        } = config
        else {
            return Err(anyhow!("invalid config for S3Storage"));
        };
        if bucket.trim().is_empty() || access_key.trim().is_empty() || secret_key.trim().is_empty() {
            return Err(anyhow!("S3 bucket, access_key, and secret_key are required"));
        }
        Ok(Self {
            client: reqwest::Client::new(),
            endpoint: endpoint.trim().trim_end_matches('/').to_string(),
            bucket: bucket.trim().to_string(),
            region: if region.trim().is_empty() {
                "us-east-1".to_string()
            } else {
                region.trim().to_string()
            },
            access_key: access_key.trim().to_string(),
            secret_key: secret_key.trim().to_string(),
            prefix: prefix.trim().trim_matches('/').to_string(),
            force_path_style,
        })
    }

    fn object_key(&self, event_folder: &str, filename: &str) -> String {
        let folder = sanitize_folder_name(event_folder);
        let file = sanitize_filename(filename);
        if self.prefix.is_empty() {
            format!("{folder}/{file}")
        } else {
            format!("{}/{folder}/{file}", self.prefix)
        }
    }

    fn build_url_and_host(&self, key: Option<&str>, query: &str) -> Result<(String, String, String)> {
        let base = if self.endpoint.is_empty() {
            format!("https://s3.{}.amazonaws.com", self.region)
        } else {
            self.endpoint.clone()
        };
        let without_scheme = base
            .strip_prefix("https://")
            .or_else(|| base.strip_prefix("http://"))
            .unwrap_or(&base);
        let scheme = if base.starts_with("http://") { "http" } else { "https" };
        let encoded_key = key
            .map(|k| {
                k.split('/')
                    .map(|seg| urlencoding::encode(seg).into_owned())
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .unwrap_or_default();

        let (host, canonical_uri) = if self.force_path_style || !self.endpoint.is_empty() {
            let path = if encoded_key.is_empty() {
                format!("/{}", self.bucket)
            } else {
                format!("/{}/{}", self.bucket, encoded_key)
            };
            (without_scheme.to_string(), path)
        } else {
            let path = if encoded_key.is_empty() {
                "/".to_string()
            } else {
                format!("/{encoded_key}")
            };
            (format!("{}.{}", self.bucket, without_scheme), path)
        };

        let url = if query.is_empty() {
            format!("{scheme}://{host}{canonical_uri}")
        } else {
            format!("{scheme}://{host}{canonical_uri}?{query}")
        };
        Ok((url, host, canonical_uri))
    }

    fn sign_headers(
        &self,
        method: &str,
        host: &str,
        canonical_uri: &str,
        canonical_query: &str,
        payload: &[u8],
    ) -> (String, String, String) {
        let now = chrono::Utc::now();
        let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
        let date_stamp = now.format("%Y%m%d").to_string();
        let payload_hash = hex::encode(Sha256::digest(payload));

        let canonical_headers = format!(
            "host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n"
        );
        let signed_headers = "host;x-amz-content-sha256;x-amz-date";
        let canonical_request = format!(
            "{method}\n{canonical_uri}\n{canonical_query}\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
        );

        let scope = format!("{date_stamp}/{}/s3/aws4_request", self.region);
        let string_to_sign = format!(
            "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
            hex::encode(Sha256::digest(canonical_request.as_bytes()))
        );

        let k_date = hmac_sha256(format!("AWS4{}", self.secret_key).as_bytes(), date_stamp.as_bytes());
        let k_region = hmac_sha256(&k_date, self.region.as_bytes());
        let k_service = hmac_sha256(&k_region, b"s3");
        let k_signing = hmac_sha256(&k_service, b"aws4_request");
        let signature = hex::encode(hmac_sha256(&k_signing, string_to_sign.as_bytes()));

        let authorization = format!(
            "AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={signed_headers}, Signature={signature}",
            self.access_key
        );
        (amz_date, payload_hash, authorization)
    }
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC key valid");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

#[async_trait]
impl StorageBackend for S3Storage {
    async fn ensure_event_folder(
        &self,
        folder_name: &str,
        _cached_remote_folder_id: Option<&str>,
    ) -> Result<String> {
        Ok(sanitize_folder_name(folder_name))
    }

    async fn upload_file(
        &self,
        event_folder_name: &str,
        _remote_folder_id: &str,
        stored_filename: &str,
        mime_type: &str,
        local_path: &Path,
    ) -> Result<UploadedRemote> {
        let key = self.object_key(event_folder_name, stored_filename);
        let bytes = tokio::fs::read(local_path).await?;
        let (url, host, uri) = self.build_url_and_host(Some(&key), "")?;
        let (amz_date, payload_hash, auth) = self.sign_headers("PUT", &host, &uri, "", &bytes);

        let resp = self
            .client
            .put(&url)
            .header("Host", &host)
            .header("x-amz-date", &amz_date)
            .header("x-amz-content-sha256", &payload_hash)
            .header("Authorization", &auth)
            .header("Content-Type", mime_type)
            .body(bytes)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("S3 PUT failed {status}: {text}"));
        }
        Ok(UploadedRemote {
            remote_file_id: key,
            remote_web_url: Some(url),
        })
    }

    async fn download_bytes(
        &self,
        event_folder_name: &str,
        stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<Vec<u8>> {
        let key = if remote_file_id.is_empty() {
            self.object_key(event_folder_name, stored_filename)
        } else {
            remote_file_id.to_string()
        };
        let (url, host, uri) = self.build_url_and_host(Some(&key), "")?;
        let (amz_date, payload_hash, auth) = self.sign_headers("GET", &host, &uri, "", &[]);
        let resp = self
            .client
            .get(&url)
            .header("Host", &host)
            .header("x-amz-date", &amz_date)
            .header("x-amz-content-sha256", &payload_hash)
            .header("Authorization", &auth)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("S3 GET failed {status}: {text}"));
        }
        Ok(resp.bytes().await?.to_vec())
    }

    async fn delete_file(
        &self,
        event_folder_name: &str,
        stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<()> {
        let key = if remote_file_id.is_empty() {
            self.object_key(event_folder_name, stored_filename)
        } else {
            remote_file_id.to_string()
        };
        let (url, host, uri) = self.build_url_and_host(Some(&key), "")?;
        let (amz_date, payload_hash, auth) = self.sign_headers("DELETE", &host, &uri, "", &[]);
        let resp = self
            .client
            .delete(&url)
            .header("Host", &host)
            .header("x-amz-date", &amz_date)
            .header("x-amz-content-sha256", &payload_hash)
            .header("Authorization", &auth)
            .send()
            .await?;
        if !resp.status().is_success() && resp.status().as_u16() != 404 {
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("S3 DELETE failed: {text}"));
        }
        Ok(())
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult> {
        let query = "list-type=2&max-keys=1";
        let (url, host, uri) = self.build_url_and_host(None, query)?;
        let (amz_date, payload_hash, auth) = self.sign_headers("GET", &host, &uri, query, &[]);
        let resp = self
            .client
            .get(&url)
            .header("Host", &host)
            .header("x-amz-date", &amz_date)
            .header("x-amz-content-sha256", &payload_hash)
            .header("Authorization", &auth)
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Ok(ConnectionTestResult {
                ok: false,
                message: format!("S3 returned {status}"),
                details: Some(text),
            });
        }
        Ok(ConnectionTestResult {
            ok: true,
            message: format!("Connected to S3 bucket: {}", self.bucket),
            details: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_prefix_event_key() {
        let s3 = S3Storage::new(StorageConfig::S3 {
            endpoint: "https://s3.us-east-1.amazonaws.com".into(),
            bucket: "my-bucket".into(),
            region: "us-east-1".into(),
            access_key: "AKIA123456".into(),
            secret_key: "SECRET123".into(),
            prefix: "events/2026".into(),
            force_path_style: true,
        })
        .unwrap();
        assert_eq!(s3.object_key("Gala Night", "photo 1.jpg"), "events/2026/Gala Night/photo_1.jpg");
    }
}
