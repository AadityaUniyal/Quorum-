import json
import re
import logging
from typing import Any

from app.config import settings

logger = logging.getLogger(__name__)

def run_critic_agent(ocr_text: str, extracted_fields: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """
    Critic Agent: Checks extracted values against the raw OCR text.
    Returns a dictionary of: { field_key: { "score": float, "notes": str } }
    """
    import asyncio
    local_result = run_local_critic(ocr_text, extracted_fields)
    if settings.LLM_PREFERRED_PROVIDER != "gemini" or not settings.GEMINI_API_KEY:
        return local_result

    try:
        # Enforce an 8-second internal budget so we fall back to local before the 15s thread timeout
        return asyncio.run(asyncio.wait_for(call_gemini_critic(ocr_text, extracted_fields), timeout=8.0))
    except Exception as e:
        logger.warning(f"Centralized Critic Agent failed or timed out: {e}. Falling back to local critic.")
        return local_result

async def call_gemini_critic(ocr_text: str, extracted_fields: dict[str, Any]) -> dict[str, dict[str, Any]]:
    from app.services.llm import call_llm_cached
    prompt = f"""
    You are a Critic Agent. Your task is to verify if the extracted field values match the original OCR text.
    For each field in the extracted JSON, check if it is correct or contains hallucinations/errors.

    Assign a score between 0.0 (completely wrong/hallucinated) and 1.0 (perfectly accurate).
    Provide brief verification notes.

    Extracted Fields:
    {json.dumps(extracted_fields, indent=2)}

    OCR Text:
    {ocr_text}

    Respond ONLY with a valid JSON block of the format:
    {{
        "field_key": {{
            "score": 0.95,
            "notes": "Matches OCR text exactly"
        }}
    }}
    Do not include markdown code block formatting.
    """

    response_text, provider, from_cache = await call_llm_cached(
        prompt=prompt,
        temperature=0.0,
        use_cache=True
    )
    
    # Strip any markdown wrappers if returned
    clean_text = response_text.strip()
    if clean_text.startswith("```json"):
        clean_text = clean_text[7:]
    if clean_text.endswith("```"):
        clean_text = clean_text[:-3]
    return json.loads(clean_text.strip())


ID_KEYS = {"invoice_number", "rfq_reference", "certificate_number", "part_number", "po_number"}
NAME_KEYS = {"vendor_name", "bill_to", "client_name", "contractor_name", "manufacturer"}
POSITIVE_KEYS = {"total_amount", "subtotal"}
NON_NEGATIVE_KEYS = {"tax", "shipping", "discount"}
_NOT_IDS = {"payment", "terms", "invoice", "number", "date", "due", "total", "amount", "bill", "billed", "to", "from",
            "net", "days", "no", "ref", "reference", "page", "tax", "vat", "subtotal", "n/a", "na", "none"}


def plausibility_problem(key: str, val: str) -> str | None:
    """Type-level sanity check. A value can literally appear in the OCR text and still be the WRONG value
    (e.g. invoice_number = 'PAYMENT'), so presence alone is never enough."""
    from app.services.invoice_parser import parse_amount, parse_date

    v = val.strip()
    if key in ID_KEYS:
        if not re.search(r"\d", v) or v.lower() in _NOT_IDS or len(v) > 40 or len(v) < 2:
            return f"'{v}' does not look like an identifier"
    elif key in NAME_KEYS:
        letters = len(re.findall(r"[A-Za-z\u00C0-\u024F]", v))
        if letters < 3 or parse_amount(v) is not None and letters < 3 * 2 or len(v) > 120 or v.lower() in _NOT_IDS:
            return f"'{v}' does not look like a company/person name"
        if re.fullmatch(r"[$€£₹¥\s\d.,\-]+", v):
            return f"'{v}' is an amount, not a name"
        from app.services.invoice_parser import NON_NAME

        if NON_NAME.match(v):
            return f"'{v}' is a document label, not a company name"
    elif key.endswith("_date") or key == "date":
        if not (parse_date(v) or re.search(r"\d{4}", v)):
            return f"'{v}' is not a recognisable date"
    elif key in POSITIVE_KEYS or key in NON_NEGATIVE_KEYS:
        amt = parse_amount(v)
        if amt is None:
            return f"'{v}' is not a number"
        if key in POSITIVE_KEYS and amt <= 0:
            return f"{key} must be greater than zero (found {amt})"
        if key in NON_NEGATIVE_KEYS and amt < 0:
            return f"{key} cannot be negative (found {amt})"
    return None


def run_local_critic(ocr_text: str, extracted_fields: dict[str, Any]) -> dict[str, dict[str, Any]]:
    evaluations = {}
    ocr_lower = ocr_text.lower()

    for key, val in extracted_fields.items():
        # Handle list/tabular fields such as line_items
        if isinstance(val, list):
            if not val:
                evaluations[key] = {
                    "score": 0.95,
                    "notes": "No tabular items detected; empty item list consistent with document."
                }
                continue
            matched_items = 0
            for item in val:
                if isinstance(item, dict):
                    desc = str(item.get("description") or item.get("name") or "").lower().strip()
                    tot = str(item.get("total") or "").replace("$", "").replace(",", "").strip()
                    if (desc and desc in ocr_lower) or (tot and tot in ocr_lower):
                        matched_items += 1
                elif str(item).lower() in ocr_lower:
                    matched_items += 1
            ratio = matched_items / len(val) if val else 1.0
            eval_score = 0.95 if ratio >= 0.5 else 0.70
            evaluations[key] = {
                "score": eval_score,
                "notes": f"Table line items verified against OCR text ({matched_items}/{len(val)} items matched)."
            }
            continue

        val_str = str(val).strip()

        if not val_str or val_str == "N/A":
            evaluations[key] = {
                "score": 0.40,
                "notes": "Field value not found in text or is empty."
            }
            continue

        if key == "currency":  # derived from symbols/codes in the text, not a literal substring
            evaluations[key] = {"score": 0.95, "notes": f"Currency inferred from document symbols: {val_str}."}
            continue

        problem = plausibility_problem(key, val_str)
        if problem:
            evaluations[key] = {"score": 0.15, "notes": f"Implausible value: {problem}."}
            continue

        if key == "vendor_name":
            from app.services.invoice_parser import COMPANY_SUFFIX

            if not COMPANY_SUFFIX.search(val_str):
                evaluations[key] = {"score": 0.75, "notes": f"'{val_str}' has no legal/business marker; confirm the vendor."}
                continue

        # Dates / amounts are verified semantically (format-independent) against the source text
        from app.services.invoice_parser import amounts_in, iter_dates, parse_amount, parse_date

        if (key.endswith("_date") or key == "date") and parse_date(val_str):
            if parse_date(val_str) in iter_dates(ocr_text):
                evaluations[key] = {"score": 0.97, "notes": f"Verified: date {val_str} found in source."}
                continue
        elif key in POSITIVE_KEYS | NON_NEGATIVE_KEYS:
            amt = parse_amount(val_str)
            seen = amounts_in(ocr_text)
            if amt is not None and abs(amt) in seen:
                evaluations[key] = {"score": 0.97, "notes": f"Verified: amount {val_str} found in source."}
                continue
            if amt is not None and key == "tax" and len(seen) <= 400 and any((abs(amt) - a) in seen for a in seen):
                evaluations[key] = {"score": 0.95, "notes": f"Verified: {val_str} equals the sum of two taxes in the source (e.g. CGST+SGST)."}
                continue
            if amt is not None and key in NON_NEGATIVE_KEYS and amt == 0:
                evaluations[key] = {"score": 0.9, "notes": "Zero/absent adjustment (not stated in the document)."}
                continue

        # Clean currency symbols for presence check
        clean_val = val_str.replace("$", "").replace(",", "").strip()

        # Check if the value is contained inside the OCR text
        if clean_val.lower() in ocr_lower or val_str.lower() in ocr_lower:
            evaluations[key] = {
                "score": 0.98,
                "notes": f"Verified: '{val_str}' matches text segment."
            }
        else:
            # Numeric conversion check
            try:
                float_val = float(clean_val)
                found = False
                for token in ocr_lower.split():
                    clean_token = token.replace("$", "").replace(",", "").strip(".:;!?")
                    try:
                        if float(clean_token) == float_val:
                            found = True
                            break
                    except ValueError:
                        continue
                if found:
                    evaluations[key] = {
                        "score": 0.95,
                        "notes": f"Value match found via numeric conversion: {val_str}"
                    }
                    continue
            except ValueError:
                pass

            evaluations[key] = {
                "score": 0.50,
                "notes": f"Warning: value '{val_str}' could not be verified in OCR text."
            }

    return evaluations
