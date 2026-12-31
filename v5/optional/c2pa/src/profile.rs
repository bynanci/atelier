//! The profile is intentionally narrower than the SDK's generic validation.
use crate::{
    Asset, Result,
    binding::{Provider, STANDARD, SoftBindingProvider},
};
use serde_json::{Value, json};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const NAME: &str = "Atelier Provisional Mirror";
const TITLE: &str = "Atelier Provisional Mirror · Unfinished provisional AI draft";
const MODEL: &str = "c2pa.types.model";
const IPTC: &str = "http://cv.iptc.org/newscodes/digitalsourcetype/";
const ACTIONS: &str = "c2pa.actions.v2";
pub const INGREDIENT: &str = "c2pa.ingredient.v3";
pub const SOFT_BINDING: &str = "dev.bynanci.atelier.soft-binding";
pub const MIME: &str = "image/png";

/// Provisional custom assertion payload. It is deliberately not labelled
/// `c2pa.soft-binding`: that label is reserved for a standardized assertion.
pub fn soft_binding(digest: &str, width: u32, height: u32, query: Option<&str>) -> Result<Value> {
    if digest.len() != 16
        || !digest
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        || width == 0
        || height == 0
        || width > 16_777_216
        || height > 16_777_216
        || query.is_some_and(|uri| {
            !uri.starts_with("https://") || !uri.contains("{digest}") || uri.contains(['\r', '\n'])
        })
    {
        return Err("Invalid local soft-binding record.");
    }
    let mut data = json!({"algorithm":"dHash-64","digest":digest,"width":width,"height":height});
    if let Some(uri) = query {
        data["queryUriTemplate"] = json!(uri);
    }
    Ok(json!({"label":SOFT_BINDING,"data":data}))
}
const TDM: &str = "cawg.training-mining";
const USES: [&str; 4] = [
    "cawg.ai_generative_training",
    "cawg.ai_training",
    "cawg.ai_inference",
    "cawg.data_mining",
];

pub fn tdm_assertion(policy: &str, info: Option<&str>) -> Result<Value> {
    if !["allowed", "notAllowed", "constrained"].contains(&policy)
        || (policy == "constrained") != info.is_some()
        || info.is_some_and(|s| {
            s.trim().is_empty() || s.len() > 1024 || s.chars().any(char::is_control)
        })
    {
        return Err(
            "Only constrained TDM requires --tdm-constraint with 1 to 1024 bytes of public text.",
        );
    }
    let mut entry = json!({"use":policy});
    if let Some(text) = info {
        entry["constraint_info"] = json!(text);
    }
    let mut entries = json!({});
    for name in USES {
        entries[name] = entry.clone();
    }
    Ok(json!({"label":TDM, "data":{"entries":entries}}))
}

pub fn draft(tdm: Value) -> Value {
    json!({
        "claim_version": 2,
        "claim_generator_info": [{"name": NAME, "version": VERSION}],
        "title": TITLE,
        "format": MIME,
        "ingredients": [{
            "title": "Generative image model",
            "format": "application/octet-stream",
            "relationship": "inputTo",
            "data_types": [{"type": MODEL}],
            "description": "AI model used to generate an unfinished atmospheric draft."
        }],
        "assertions": [
            {"label": ACTIONS, "data": {"allActionsIncluded": false, "actions": [{
                "action": "c2pa.created",
                "digitalSourceType": format!("{IPTC}trainedAlgorithmicMedia"),
                "description": TITLE
            }]}},
            {"label": "c2pa.ai-disclosure", "data": {
                "modelType": MODEL, "contentProfile": {"humanOversightLevel": "prompt_guided"}
            }},
            {"label": "dev.bynanci.atelier.provisional", "data": {
                "name": NAME, "status": "unfinished provisional AI draft",
                "finishedArtwork": false, "museumOriginal": false
            }},
            tdm
        ]
    })
}

pub fn chronicle(header: &Value, strokes: &[Value], root: &str, tdm: Value) -> Result<Value> {
    if header["schema"] != "atelier.chronicle/v1"
        || root.len() != 64
        || !root
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        || !(1..=10_000).contains(&strokes.len())
    {
        return Err("Invalid chronicle header, root or stroke count.");
    }
    let mut groups = Vec::new();
    let mut actions = Vec::new();
    let mut offset = 0;
    for (origin, code, description) in [
        (
            "simulated_study",
            "algorithmicMedia",
            "Simulated material study",
        ),
        ("human_marks", "digitalCreation", "Recorded pen layer"),
    ] {
        let count = strokes[offset..]
            .iter()
            .take_while(|s| s["origin"] == origin)
            .count();
        if count == 0 {
            continue;
        }
        let source = format!("{IPTC}{code}");
        groups.push(json!({"origin": origin, "count": count, "digitalSourceType": source}));
        actions.push(json!({
            "action": if offset == 0 { "c2pa.created" } else { "c2pa.edited" },
            "digitalSourceType": source, "description": description
        }));
        offset += count;
    }
    if offset != strokes.len() {
        return Err("Unexpected stroke origins or layer order.");
    }
    Ok(json!({
        "claim_version": 2,
        "claim_generator_info": [{"name": "Atelier Chronicle", "version": VERSION}],
        "title": "Atelier · Stroke replay",
        "format": MIME,
        "assertions": [
            {"label": ACTIONS, "data": {"allActionsIncluded": false, "actions": actions}},
            {"label": "io.github.bynanci.atelier.chronicle", "data": {
                "schema": header["schema"], "chain": "SHA-256", "root": root, "count": strokes.len(),
                "sources": groups, "museumOriginal": false, "physicalInputVerified": false
            }},
            tdm
        ]
    }))
}

// Require exact assertion bodies, a single copy of every label, and a
// metadata-only model ingredient for drafts. The SDK adds ingredient labels.
pub fn check(actual: &Value, expected: &Value) -> Result<()> {
    if actual["claim_version"] != 2 || actual["title"] != expected["title"] {
        return Err("Expected a version 2 Atelier claim.");
    }
    let items = actual["ingredients"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    if expected["ingredients"].is_array() {
        if items.len() != 1
            || items[0]["label"] != INGREDIENT
            || items[0]["relationship"] != "inputTo"
            || items[0]["data_types"] != json!([{"type": MODEL}])
            || ["data", "thumbnail", "informational_uri"]
                .iter()
                .any(|key| items[0].get(key).is_some())
        {
            return Err("Expected a metadata-only model ingredient.");
        }
    } else if !items.is_empty() {
        return Err("Unexpected replay ingredients.");
    }
    let assertions = actual["assertions"]
        .as_array()
        .ok_or("Missing signed assertions.")?;
    let required = expected["assertions"]
        .as_array()
        .ok_or("Missing profile assertions.")?;
    if assertions.len() != required.len()
        || !required.iter().all(|needed| {
            assertions.iter().any(|actual| {
                actual["label"] == needed["label"] && actual["data"] == needed["data"]
            })
        })
    {
        return Err("Provenance assertions differ from the expected profile.");
    }
    Ok(())
}

/// When a reader lacks the signing options, recover only supported choices
/// and recompute their complete assertion bodies from the supplied replay.
/// Never replace an undeclared v5 policy with today's default.
pub fn expected_replay(actual: &Value, asset: &Asset) -> Result<Value> {
    let assertions = actual["assertions"]
        .as_array()
        .ok_or("Missing replay assertions.")?;
    let mut expected = asset.manifest.clone();
    let required = expected["assertions"]
        .as_array_mut()
        .ok_or("Missing profile.")?;
    required.retain(|a| a["label"] != TDM);
    if let Some(tdm) = assertions.iter().find(|a| a["label"] == TDM) {
        let first = &tdm["data"]["entries"][USES[0]];
        required.push(tdm_assertion(
            first["use"].as_str().unwrap_or(""),
            first["constraint_info"].as_str(),
        )?);
    } else if !actual["claim_generator_info"][0]["version"]
        .as_str()
        .is_some_and(|v| v.starts_with("5."))
    {
        return Err("Missing CAWG policy.");
    }
    if assertions.iter().any(|a| a["label"] == STANDARD) {
        required.push(Provider::Iscc.assertion(&asset.png)?);
    } else if assertions.iter().any(|a| a["label"] == SOFT_BINDING) {
        required.push(Provider::Dhash64.assertion(&asset.png)?);
    }
    Ok(expected)
}

pub fn summary(manifest: &Value) -> String {
    let Some(assertions) = manifest["assertions"].as_array() else {
        return "No policy declared".into();
    };
    let policy = assertions
        .iter()
        .find(|a| a["label"] == TDM)
        .and_then(|a| a["data"]["entries"][USES[0]]["use"].as_str())
        .unwrap_or("undeclared");
    let fingerprint = if assertions.iter().any(|a| a["label"] == STANDARD) {
        "io.iscc.v0 (IEP-0020 draft)"
    } else if assertions.iter().any(|a| a["label"] == SOFT_BINDING) {
        "local dHash-64"
    } else {
        "none"
    };
    format!("CAWG TDM {policy} (machine-readable intent only, no DRM). Fingerprint {fingerprint}")
}
