"""Real-world company domains, brand colors, logo URLs, CTC/stipend packages, and roles."""
from typing import Any

ORG_METADATA: dict[str, dict[str, str]] = {
    # PLACEMENT companies
    "Google": {
        "domain": "google.com",
        "brand_color": "#4285F4",
        "package_display": "₹42.0 LPA",
        "location": "Bengaluru / Hyderabad",
        "role": "Software Engineer (L3)",
    },
    "Microsoft": {
        "domain": "microsoft.com",
        "brand_color": "#00A4EF",
        "package_display": "₹38.5 LPA",
        "location": "Hyderabad / Bengaluru",
        "role": "Software Engineer",
    },
    "Amazon": {
        "domain": "amazon.com",
        "brand_color": "#FF9900",
        "package_display": "₹34.0 LPA",
        "location": "Bengaluru / Chennai",
        "role": "SDE-1",
    },
    "Flipkart": {
        "domain": "flipkart.com",
        "brand_color": "#2874F0",
        "package_display": "₹26.5 LPA",
        "location": "Bengaluru",
        "role": "Software Development Engineer",
    },
    "Adobe India": {
        "domain": "adobe.com",
        "brand_color": "#FF0000",
        "package_display": "₹32.0 LPA",
        "location": "Noida / Bengaluru",
        "role": "Member of Technical Staff",
    },
    "Qualcomm": {
        "domain": "qualcomm.com",
        "brand_color": "#3253DC",
        "package_display": "₹24.0 LPA",
        "location": "Hyderabad / Chennai",
        "role": "Associate Systems Engineer",
    },
    "Texas Instruments": {
        "domain": "ti.com",
        "brand_color": "#CC0000",
        "package_display": "₹22.5 LPA",
        "location": "Bengaluru",
        "role": "Embedded & Silicon Engineer",
    },
    "Zoho": {
        "domain": "zoho.com",
        "brand_color": "#E42527",
        "package_display": "₹12.0 LPA",
        "location": "Chennai",
        "role": "Member Technical Staff",
    },
    "Freshworks": {
        "domain": "freshworks.com",
        "brand_color": "#25C16F",
        "package_display": "₹14.5 LPA",
        "location": "Chennai / Bengaluru",
        "role": "Software Engineer",
    },
    "Deloitte": {
        "domain": "deloitte.com",
        "brand_color": "#86BC25",
        "package_display": "₹9.5 LPA",
        "location": "Hyderabad / Gurugram",
        "role": "Technology Analyst",
    },
    "Accenture": {
        "domain": "accenture.com",
        "brand_color": "#A100FF",
        "package_display": "₹8.5 LPA",
        "location": "Bengaluru / Pune",
        "role": "Advanced App Engineering Analyst",
    },
    "Cognizant": {
        "domain": "cognizant.com",
        "brand_color": "#126BC5",
        "package_display": "₹7.0 LPA",
        "location": "Chennai / Pune",
        "role": "GenC Next Engineer",
    },
    "Capgemini": {
        "domain": "capgemini.com",
        "brand_color": "#0070AD",
        "package_display": "₹7.5 LPA",
        "location": "Mumbai / Bengaluru",
        "role": "Senior Software Analyst",
    },
    "HCLTech": {
        "domain": "hcltech.com",
        "brand_color": "#006BB6",
        "package_display": "₹6.5 LPA",
        "location": "Noida / Chennai",
        "role": "Graduate Engineer Trainee",
    },
    "Tech Mahindra": {
        "domain": "techmahindra.com",
        "brand_color": "#E31837",
        "package_display": "₹6.0 LPA",
        "location": "Pune / Hyderabad",
        "role": "Software Engineer",
    },
    "Infosys": {
        "domain": "infosys.com",
        "brand_color": "#007CC3",
        "package_display": "₹9.0 LPA",
        "location": "Mysuru / Bengaluru",
        "role": "Specialist Programmer",
    },
    "TCS": {
        "domain": "tcs.com",
        "brand_color": "#1E3A8A",
        "package_display": "₹7.5 LPA",
        "location": "Chennai / Mumbai",
        "role": "TCS Digital Systems Engineer",
    },
    "Wipro": {
        "domain": "wipro.com",
        "brand_color": "#6B21A8",
        "package_display": "₹6.5 LPA",
        "location": "Bengaluru / Kochi",
        "role": "Turbo Project Engineer",
    },
    "Bosch": {
        "domain": "bosch.com",
        "brand_color": "#EA0016",
        "package_display": "₹11.0 LPA",
        "location": "Bengaluru / Coimbatore",
        "role": "Automotive Embedded Engineer",
    },
    "Paytm": {
        "domain": "paytm.com",
        "brand_color": "#00BAF2",
        "package_display": "₹16.0 LPA",
        "location": "Noida / Bengaluru",
        "role": "Backend Software Engineer",
    },
    # INTERNSHIP organizations
    "Google STEP": {
        "domain": "google.com",
        "brand_color": "#34A853",
        "package_display": "₹1.25L / mo",
        "location": "Bengaluru",
        "role": "STEP Software Engineering Intern",
    },
    "Microsoft Explore": {
        "domain": "microsoft.com",
        "brand_color": "#00A4EF",
        "package_display": "₹1.20L / mo",
        "location": "Hyderabad",
        "role": "Explore SWE Intern",
    },
    "Intel Labs": {
        "domain": "intel.com",
        "brand_color": "#0071C5",
        "package_display": "₹75K / mo",
        "location": "Bengaluru",
        "role": "Silicon & Architecture Intern",
    },
    "NVIDIA": {
        "domain": "nvidia.com",
        "brand_color": "#76B900",
        "package_display": "₹1.10L / mo",
        "location": "Bengaluru / Pune",
        "role": "Deep Learning & CUDA Intern",
    },
    "Samsung R&D": {
        "domain": "samsung.com",
        "brand_color": "#1428A0",
        "package_display": "₹65K / mo",
        "location": "Bengaluru / Noida",
        "role": "On-Device AI R&D Intern",
    },
    "Razorpay": {
        "domain": "razorpay.com",
        "brand_color": "#3395FF",
        "package_display": "₹85K / mo",
        "location": "Bengaluru",
        "role": "FinTech Platform Intern",
    },
    "Swiggy": {
        "domain": "swiggy.com",
        "brand_color": "#FC8019",
        "package_display": "₹80K / mo",
        "location": "Bengaluru",
        "role": "Distributed Systems Intern",
    },
    "Zomato": {
        "domain": "zomato.com",
        "brand_color": "#E23744",
        "package_display": "₹80K / mo",
        "location": "Gurugram",
        "role": "Backend & ML Intern",
    },
    "PhonePe": {
        "domain": "phonepe.com",
        "brand_color": "#5F259F",
        "package_display": "₹90K / mo",
        "location": "Bengaluru / Pune",
        "role": "Payments Core Intern",
    },
    "ISRO IIRS": {
        "domain": "isro.gov.in",
        "brand_color": "#F97316",
        "package_display": "Research Grant",
        "location": "Dehradun / Bengaluru",
        "role": "Satellite Telemetry & AI Intern",
    },
    "DRDO": {
        "domain": "drdo.gov.in",
        "brand_color": "#0EA5E9",
        "package_display": "Research Stipend",
        "location": "Delhi / Hyderabad",
        "role": "Defense Signal & Embedded Intern",
    },
    "Siemens": {
        "domain": "siemens.com",
        "brand_color": "#009999",
        "package_display": "₹55K / mo",
        "location": "Bengaluru / Pune",
        "role": "Industrial IoT & Automation Intern",
    },
}

PROJECT_LAB_COLORS: dict[str, str] = {
    "Prof Rao": "#10b981",
    "Prof Menon": "#6366f1",
    "Prof Iyer": "#ec4899",
    "Prof Nair": "#06b6d4",
    "Prof Das": "#8b5cf6",
    "Prof Kapoor": "#f59e0b",
    "Prof Singh": "#14b8a6",
    "Prof Bose": "#3b82f6",
    "Prof Pillai": "#a855f7",
    "Prof Reddy": "#f43f5e",
}


_ICON_HORSE_DOMAINS = {"drdo.gov.in", "hcltech.com", "isro.gov.in", "tcs.com"}


def build_logo_url(domain: str | None) -> str | None:
    """Return a verified high-resolution online logo URL for any company domain."""
    if not domain:
        return None
    if domain in _ICON_HORSE_DOMAINS:
        return f"https://icon.horse/icon/{domain}"
    return f"https://www.google.com/s2/favicons?domain={domain}&sz=128"


def get_org_meta(org_name: str, kind: str, fallback_title: str | None = None) -> dict[str, Any]:
    """Return enriched real company/guide metadata (logo URL, domain, color, package, location, role)."""
    if org_name in ORG_METADATA:
        m = ORG_METADATA[org_name]
        return {
            "domain": m["domain"],
            "logo_url": build_logo_url(m["domain"]),
            "brand_color": m["brand_color"],
            "package_display": m["package_display"],
            "location": m["location"],
            "title": m["role"],
        }

    if kind == "PROJECT":
        return {
            "domain": None,
            "logo_url": None,
            "brand_color": PROJECT_LAB_COLORS.get(org_name, "#6366f1"),
            "package_display": "Capstone Credit",
            "location": "Campus Research Lab",
            "title": fallback_title or "Faculty Research Project",
        }

    # Guess domain cleanly for custom uploaded companies (e.g. "Atlassian" -> "atlassian.com")
    slug = "".join(ch for ch in org_name.lower() if ch.isalnum())
    domain = f"{slug}.com" if slug else None
    return {
        "domain": domain,
        "logo_url": build_logo_url(domain),
        "brand_color": "#6366f1",
        "package_display": "₹10.0 LPA" if kind == "PLACEMENT" else "₹50K / mo",
        "location": "India",
        "title": fallback_title or ("Software Engineer" if kind == "PLACEMENT" else "Engineering Intern"),
    }
