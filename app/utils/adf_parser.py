"""
Atlassian Document Format (ADF) → plain text / HTML parser.

ADF is a recursive JSON tree.  This module walks the tree depth-first and
produces either:
  - plain text  (adf_to_text)   — suitable for feeding to an LLM
  - safe HTML   (adf_to_html)   — suitable for rendering in the UI,
                                   with <img> tags proxied via /api/jira/attachment/{id}
"""

from html import escape
from typing import Any


# ── Plain-text converter ──────────────────────────────────────────────────────

def adf_to_text(node: Any, _depth: int = 0) -> str:
    """Recursively convert an ADF node (dict) to plain text."""
    if node is None:
        return ""
    if isinstance(node, str):
        return node
    if not isinstance(node, dict):
        return ""

    node_type: str = node.get("type", "")

    if node_type == "text":
        return node.get("text", "")
    if node_type == "hardBreak":
        return "\n"

    parts = [adf_to_text(c, _depth + 1) for c in node.get("content", [])]
    text = "".join(parts)

    BLOCK_NODES = {
        "paragraph", "heading", "bulletList", "orderedList",
        "listItem", "blockquote", "panel", "codeBlock", "rule",
    }
    if node_type in BLOCK_NODES:
        text = text.rstrip(" ")
        if not text.endswith("\n"):
            text += "\n"
    return text


# ── HTML converter ────────────────────────────────────────────────────────────

def adf_to_html(node: Any, media_map: dict[str, str] | None = None) -> str:
    """
    Recursively convert an ADF node to an HTML string.

    Images (media nodes) are rendered as <img> tags pointing to
    /api/jira/attachment/{id} — a backend proxy that adds Jira Basic Auth.

    media_map: optional dict mapping Atlassian Media UUID → numeric Jira
               attachment ID, used to resolve ADF media node IDs to the
               correct attachment content endpoint.
    """
    if node is None:
        return ""
    if not isinstance(node, dict):
        return ""

    node_type: str = node.get("type", "")
    attrs: dict = node.get("attrs", {})
    children: list[dict] = node.get("content", [])

    # ── Inline text with marks ────────────────────────────────────────────────
    if node_type == "text":
        text = escape(node.get("text", ""))
        for mark in node.get("marks", []):
            mt = mark.get("type", "")
            if mt == "strong":
                text = f"<strong>{text}</strong>"
            elif mt == "em":
                text = f"<em>{text}</em>"
            elif mt == "code":
                text = f"<code class='bg-slate-100 px-1 rounded text-xs font-mono'>{text}</code>"
            elif mt == "underline":
                text = f"<u>{text}</u>"
            elif mt == "strike":
                text = f"<s>{text}</s>"
            elif mt == "link":
                href = escape(mark.get("attrs", {}).get("href", "#"))
                text = (
                    f"<a href='{href}' target='_blank' rel='noopener noreferrer' "
                    f"class='text-blue-600 underline hover:text-blue-800'>{text}</a>"
                )
        return text

    if node_type == "hardBreak":
        return "<br/>"

    if node_type == "emoji":
        return escape(attrs.get("text", attrs.get("shortName", "")))

    # ── Media (images) ────────────────────────────────────────────────────────
    if node_type == "media":
        media_id = attrs.get("id", "")
        media_type = attrs.get("type", "")
        if media_type == "file" and media_id:
            # Resolve ADF media UUID to Jira numeric attachment ID when possible
            attachment_id = (media_map or {}).get(media_id, media_id)
            width = attrs.get("width", "")
            w_style = f"max-width:min({min(int(width), 800)}px, 100%);" if width else "max-width:100%;"
            return (
                f"<img src='/api/jira/attachment/{escape(attachment_id)}' "
                f"alt='attachment' style='{w_style}' "
                f"class='rounded-lg border border-slate-200 my-2 shadow-sm'/>"
            )
        if media_type == "external":
            url = escape(attrs.get("url", ""))
            return (
                f"<img src='{url}' alt='image' "
                f"class='rounded-lg border border-slate-200 my-2 shadow-sm max-w-full'/>"
            )
        return ""

    if node_type == "mediaSingle":
        inner = "".join(adf_to_html(c, media_map) for c in children)
        align = "margin:0 auto;" if attrs.get("layout", "center") == "center" else ""
        return f"<div style='{align}' class='my-3'>{inner}</div>"

    if node_type == "mediaGroup":
        inner = "".join(adf_to_html(c, media_map) for c in children)
        return f"<div class='flex flex-wrap gap-2 my-3'>{inner}</div>"

    # ── Recurse children ──────────────────────────────────────────────────────
    inner = "".join(adf_to_html(c, media_map) for c in children)

    if node_type == "doc":
        return inner
    if node_type == "paragraph":
        return f"<p class='mb-2 text-sm leading-relaxed text-slate-600'>{inner}</p>" if inner.strip() else "<br/>"
    if node_type == "heading":
        level = attrs.get("level", 2)
        sizes = {
            1: "text-xl font-bold", 2: "text-lg font-bold",
            3: "text-base font-semibold", 4: "text-sm font-semibold",
            5: "text-xs font-semibold", 6: "text-xs font-medium",
        }
        cls = sizes.get(level, "text-sm font-semibold")
        return f"<h{level} class='{cls} mt-3 mb-1 text-slate-800'>{inner}</h{level}>"
    if node_type == "bulletList":
        return f"<ul class='list-disc pl-5 mb-2 space-y-0.5 text-sm'>{inner}</ul>"
    if node_type == "orderedList":
        return f"<ol class='list-decimal pl-5 mb-2 space-y-0.5 text-sm'>{inner}</ol>"
    if node_type == "listItem":
        return f"<li class='text-sm text-slate-600'>{inner}</li>"
    if node_type == "blockquote":
        return (
            f"<blockquote class='border-l-4 border-slate-300 pl-3 italic "
            f"text-slate-500 my-2'>{inner}</blockquote>"
        )
    if node_type == "codeBlock":
        lang = escape(attrs.get("language", ""))
        return (
            f"<pre class='bg-gray-800 text-green-400 p-3 rounded-md text-xs "
            f"overflow-x-auto my-2 font-mono' data-lang='{lang}'><code>{inner}</code></pre>"
        )
    if node_type == "rule":
        return "<hr class='my-3 border-slate-200'/>"
    if node_type == "panel":
        colors = {
            "info":    "bg-blue-50 border-blue-300 text-blue-800",
            "note":    "bg-yellow-50 border-yellow-300 text-yellow-800",
            "warning": "bg-orange-50 border-orange-300 text-orange-800",
            "error":   "bg-red-50 border-red-300 text-red-800",
            "success": "bg-green-50 border-green-300 text-green-800",
        }
        cls = colors.get(attrs.get("panelType", "info"), "bg-slate-50 border-slate-300 text-slate-700")
        return f"<div class='border-l-4 {cls} p-3 rounded-r-lg my-2 text-sm'>{inner}</div>"
    if node_type == "table":
        return f"<table class='w-full border-collapse text-sm my-3'>{inner}</table>"
    if node_type == "tableRow":
        return f"<tr>{inner}</tr>"
    if node_type in ("tableCell", "tableHeader"):
        tag = "th" if node_type == "tableHeader" else "td"
        cls = "font-semibold bg-slate-100" if node_type == "tableHeader" else ""
        return f"<{tag} class='border border-slate-300 px-2 py-1 {cls}'>{inner}</{tag}>"

    return inner  # fallback — just render children


# ── Entry points ──────────────────────────────────────────────────────────────

def extract_media_uuids(node: Any) -> list[str]:
    """
    Walk an ADF document and return all media-file UUIDs in document order.

    These are the Atlassian Media Platform file IDs stored in ADF media nodes
    (type == "file").  They differ from Jira's numeric attachment IDs, so we
    use positional matching to link them.
    """
    if not isinstance(node, dict):
        return []
    if node.get("type") == "media":
        attrs = node.get("attrs", {})
        if attrs.get("type") == "file":
            uid = attrs.get("id", "")
            return [uid] if uid else []
        return []
    result: list[str] = []
    for child in node.get("content", []):
        result.extend(extract_media_uuids(child))
    return result


def parse_adf_field(field_value: Any) -> str:
    """Convert a Jira ADF field to plain text (for LLM context)."""
    if field_value is None:
        return ""
    if isinstance(field_value, str):
        return field_value.strip()
    if isinstance(field_value, dict):
        return adf_to_text(field_value).strip()
    return ""


def parse_adf_field_html(field_value: Any, media_map: dict[str, str] | None = None) -> str:
    """Convert a Jira ADF field to HTML (for UI rendering, images included).

    media_map: optional {media UUID → numeric attachment ID} mapping so that
               ADF media nodes resolve to the correct proxied content URL.
    """
    if field_value is None:
        return ""
    if isinstance(field_value, str):
        return f"<p class='mb-2 text-sm text-slate-600'>{escape(field_value)}</p>"
    if isinstance(field_value, dict):
        return adf_to_html(field_value, media_map)
    return ""
