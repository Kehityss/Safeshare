use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit},
};
use anyhow::{Context, Result, anyhow};
use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString, rand_core::OsRng},
};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, Mac};
use rand::RngCore;
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

pub fn hash_password(password: &str) -> Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    let hash = argon2
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| anyhow!("password hash error: {e}"))?;
    Ok(hash.to_string())
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn encrypt_json_secret(master_key: &[u8; 32], plaintext: &str) -> Result<String> {
    let cipher = Aes256Gcm::new_from_slice(master_key).context("invalid AES key")?;
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| anyhow!("encrypt error: {e}"))?;
    let mut combined = Vec::with_capacity(12 + ciphertext.len());
    combined.extend_from_slice(&nonce_bytes);
    combined.extend_from_slice(&ciphertext);
    Ok(URL_SAFE_NO_PAD.encode(combined))
}

pub fn decrypt_json_secret(master_key: &[u8; 32], encoded: &str) -> Result<String> {
    let raw = URL_SAFE_NO_PAD
        .decode(encoded)
        .context("invalid encrypted payload")?;
    if raw.len() < 13 {
        return Err(anyhow!("encrypted payload too short"));
    }
    let (nonce_bytes, ciphertext) = raw.split_at(12);
    let cipher = Aes256Gcm::new_from_slice(master_key).context("invalid AES key")?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let plaintext = cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| anyhow!("decryption failed"))?;
    String::from_utf8(plaintext).context("invalid UTF-8 in secret")
}

pub fn sign_token(master_key: &[u8; 32], subject: &str, ttl_secs: i64) -> Result<String> {
    let exp = chrono::Utc::now().timestamp() + ttl_secs;
    let payload = format!("{subject}|{exp}");
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload.as_bytes());
    let mut mac = <HmacSha256 as KeyInit>::new_from_slice(master_key).context("hmac init")?;
    mac.update(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    Ok(format!("{payload_b64}.{sig_b64}"))
}

pub fn verify_token(master_key: &[u8; 32], token: &str) -> Option<String> {
    let (payload_b64, sig_b64) = token.split_once('.')?;
    let sig_bytes = URL_SAFE_NO_PAD.decode(sig_b64).ok()?;
    let mut mac = <HmacSha256 as KeyInit>::new_from_slice(master_key).ok()?;
    mac.update(payload_b64.as_bytes());
    mac.verify_slice(&sig_bytes).ok()?;
    let payload_raw = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
    let payload = String::from_utf8(payload_raw).ok()?;
    let (subject, exp_str) = payload.rsplit_once('|')?;
    let exp: i64 = exp_str.parse().ok()?;
    if chrono::Utc::now().timestamp() > exp {
        return None;
    }
    Some(subject.to_string())
}

pub fn random_hex(bytes_len: usize) -> String {
    let mut buf = vec![0u8; bytes_len];
    rand::thread_rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_hash_and_verify_roundtrip() {
        let hash = hash_password("super-secret-99").unwrap();
        assert!(verify_password("super-secret-99", &hash));
        assert!(!verify_password("wrong", &hash));
    }

    #[test]
    fn aes_gcm_encrypt_decrypt_roundtrip() {
        let key = [42u8; 32];
        let secret = r#"{"client_secret":"abc123","folder_id":"xyz"}"#;
        let enc = encrypt_json_secret(&key, secret).unwrap();
        assert!(!enc.contains("abc123"));
        let dec = decrypt_json_secret(&key, &enc).unwrap();
        assert_eq!(dec, secret);
    }

    #[test]
    fn token_sign_and_verify() {
        let key = [7u8; 32];
        let tok = sign_token(&key, "admin:1", 3600).unwrap();
        assert_eq!(verify_token(&key, &tok).as_deref(), Some("admin:1"));
        let expired = sign_token(&key, "admin:1", -10).unwrap();
        assert_eq!(verify_token(&key, &expired), None);
    }
}
