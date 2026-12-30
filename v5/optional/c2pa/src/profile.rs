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
pub const MIME: &str = "image/png";

pub fn draft() -> Value {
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
            }}
        ]
    })
}

pub fn chronicle(header: &Value, strokes: &[Value], root: &str) -> Result<Value> {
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
            }}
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
            assertions
                .iter()
                .any(|a| a["label"] == needed["label"] && a["data"] == needed["data"])
        })
    {
        return Err("Provenance assertions differ from the expected profile.");
    }
    Ok(())
}
