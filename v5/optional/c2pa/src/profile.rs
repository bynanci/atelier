//! The profile is intentionally narrower than the SDK's generic validation.
use crate::Result;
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
        || !digest.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        || width == 0 || height == 0 || width > 16_777_216 || height > 16_777_216
        || query.is_some_and(|uri| !uri.starts_with("https://") || !uri.contains("{digest}") || uri.contains(['\r', '\n']))
    {
        return Err("Invalid local soft-binding record.");
    }
    let mut data = json!({"algorithm":"dHash-64","digest":digest,"width":width,"height":height});
    if let Some(uri) = query { data["queryUriTemplate"] = json!(uri); }
    Ok(json!({"label":SOFT_BINDING,"data":data}))
}
pub fn draft() -> Value {
    draft_with_tdm("notAllowed").expect("default CAWG policy is valid")
}

fn tdm_assertion(policy: &str) -> Result<Value> {
    if !["allowed", "notAllowed", "constrained"].contains(&policy) {
        return Err("Invalid CAWG training and data mining policy.");
    }
    Ok(json!({"label": "cawg.training-mining", "data": {"entries": {
        "cawg.ai_generative_training": {"use": policy},
        "cawg.ai_training": {"use": policy},
        "cawg.ai_inference": {"use": policy},
        "cawg.data_mining": {"use": policy}
    }}}))
}

pub fn draft_with_tdm(policy: &str) -> Result<Value> {
    let tdm = tdm_assertion(policy)?;
    Ok(json!({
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
    }))
}

pub fn chronicle(header: &Value, strokes: &[Value], root: &str) -> Result<Value> {
    chronicle_with_tdm(header, strokes, root, "notAllowed")
}

pub fn chronicle_with_tdm(header: &Value, strokes: &[Value], root: &str, policy: &str) -> Result<Value> {
    let tdm = tdm_assertion(policy)?;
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
                if actual["label"] != needed["label"] { return false; }
                if needed["label"] == "cawg.training-mining" {
                    return valid_tdm(&actual["data"]);
                }
                actual["data"] == needed["data"]
            })
        })
    {
        return Err("Provenance assertions differ from the expected profile.");
    }
    Ok(())
}

fn valid_tdm(data: &Value) -> bool {
    let Some(entries) = data["entries"].as_object() else { return false; };
    let keys = [
        "cawg.ai_generative_training", "cawg.ai_training", "cawg.ai_inference", "cawg.data_mining",
    ];
    entries.len() == keys.len() && keys.iter().all(|key| {
        entries.get(*key).and_then(|v| v["use"].as_str())
            .is_some_and(|value| ["allowed", "notAllowed", "constrained"].contains(&value))
            && entries.get(*key).is_some_and(|v| v.as_object().is_some_and(|obj|
                obj.keys().all(|field| field == "use" || (field == "constraint_info" && v["use"] == "constrained"))))
    })
}
