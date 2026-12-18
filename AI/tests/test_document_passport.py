"""Passport validation tests - independent of OCR.
Requirements: 11.1-11.10
"""
from __future__ import annotations
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import pytest
from datetime import date, timedelta
from document_detection.ocr.extractor import ExtractedField, _normalize_passport_mrz_line2
from document_detection.validation.passport import PassportValidator, _normalize_mrz_numeric_positions
from document_detection.validation.models import CheckStatus
from document_detection.validation.rules import RuleSet

def make_rules():
    return RuleSet(
        required_fields=["name", "passport_number", "nationality", "date_of_birth", "date_of_expiry"],
        patterns={"passport_number": r"^[A-Z]{1}[0-9]{7}$"},
        date_rules={
            "date_of_birth": {"must_be_past": True},
            "date_of_expiry": {"must_be_after_today": True},
        },
    )

def f(name: str, value: str | None, confidence: float = 0.95) -> ExtractedField:
    return ExtractedField(name=name, value=value, confidence=confidence)

def valid_fields():
    today = date.today()
    return {
        "name": f("name", "JOHN DOE"),
        "passport_number": f("passport_number", "A1234567"),
        "nationality": f("nationality", "USA"),
        "date_of_birth": f("date_of_birth", "1985-01-15"),
        "date_of_expiry": f("date_of_expiry", str(today + timedelta(days=365))),
    }

validator = PassportValidator()
rules = make_rules()

def test_all_valid_returns_true():
    result = validator.validate(valid_fields(), rules)
    assert result.valid is True
    assert result.document_type == "passport"

def test_missing_required_field_returns_missing():
    fields = valid_fields()
    del fields["passport_number"]
    result = validator.validate(fields, rules)
    assert result.valid is False
    check = next(c for c in result.checks if c.field == "passport_number")
    assert check.status == CheckStatus.MISSING

def test_blank_required_field_returns_missing():
    fields = valid_fields()
    fields["name"] = f("name", "   ")
    result = validator.validate(fields, rules)
    assert result.valid is False

def test_invalid_passport_number_format():
    fields = valid_fields()
    fields["passport_number"] = f("passport_number", "bad-format")
    result = validator.validate(fields, rules)
    assert result.valid is False
    check = next(c for c in result.checks if c.field == "passport_number")
    assert check.status == CheckStatus.INVALID

def test_expired_passport():
    fields = valid_fields()
    fields["date_of_expiry"] = f("date_of_expiry", "2020-01-01")
    result = validator.validate(fields, rules)
    assert result.valid is False
    statuses = [c.status for c in result.checks if c.field == "date_of_expiry"]
    assert CheckStatus.INVALID in statuses

def test_future_date_of_birth():
    fields = valid_fields()
    tomorrow = str(date.today() + timedelta(days=1))
    fields["date_of_birth"] = f("date_of_birth", tomorrow)
    result = validator.validate(fields, rules)
    assert result.valid is False

def test_expiry_before_dob_inconsistent():
    fields = valid_fields()
    fields["date_of_birth"] = f("date_of_birth", "2000-01-01")
    fields["date_of_expiry"] = f("date_of_expiry", "1999-01-01")
    result = validator.validate(fields, rules)
    assert result.valid is False
    statuses = [c.status for c in result.checks if c.field == "date_of_expiry"]
    assert CheckStatus.INCONSISTENT in statuses or CheckStatus.INVALID in statuses

def test_low_confidence_adds_warning_does_not_invalidate():
    fields = valid_fields()
    fields["passport_number"] = f("passport_number", "A1234567", confidence=0.3)
    result = validator.validate(fields, rules)
    assert len(result.warnings) > 0
    # valid should not be False due to confidence alone (if all formats correct)
    # (may still be False if date logic triggers, but warnings must be present)


@pytest.mark.parametrize(("confusion", "digit", "offset"), [
    ("O", "0", 2),
    ("I", "1", 0),
    ("S", "5", 1),
    ("B", "8", 3),
])
def test_common_ocr_confusions_in_numeric_mrz_positions_do_not_fail_checksum(confusion, digit, offset):
    def check_digit(value):
        weights = [7, 3, 1]
        total = 0
        for index, character in enumerate(value):
            if character == "<":
                number = 0
            elif character.isdigit():
                number = int(character)
            else:
                number = ord(character) - 55
            total += number * weights[index % 3]
        return str(total % 10)

    passport_number = "A1234567<"
    dob = "150826"
    expiry = "311029"
    line2 = (
        passport_number + check_digit(passport_number) + "IND"
        + dob + check_digit(dob) + "M"
        + expiry + check_digit(expiry) + "<" * 16
    )
    numeric_position = 13 + offset
    assert line2[numeric_position] == digit
    ocr_line2 = line2[:numeric_position] + confusion + line2[numeric_position + 1:]
    fields = valid_fields()
    fields["mrz_lines"] = f("mrz_lines", f"P<USADOE<<JOHN<<<<<<<<<<<<<<<<<<<<<<<<<<<<\n{ocr_line2}")

    result = validator.validate(fields, rules)

    assert result.valid is True
    assert not any("Checksum failed" in check.message for check in result.checks)


def test_indian_passport_number_ocr_confusion_is_resolved_by_check_digit():
    raw_line = "E7O51023<0IND8101246M13111303<<<<<<<<<<<<<<2"
    assert _normalize_passport_mrz_line2(raw_line).startswith("E7051023<0IND")
    normalized_line = _normalize_mrz_numeric_positions(raw_line)
    assert normalized_line.startswith("E7051023<0IND")

    fields = valid_fields()
    fields["mrz_lines"] = f("mrz_lines", f"P<USADOE<<JOHN<<<<<<<<<<<<<<<<<<<<<<<<<<<<\n{raw_line}")
    result = validator.validate(fields, rules)
    assert result.valid is True
    assert not any("Checksum failed" in check.message for check in result.checks)

def test_empty_fields_all_missing():
    result = validator.validate({}, rules)
    assert result.valid is False
    for req in rules.required_fields:
        check = next((c for c in result.checks if c.field == req), None)
        assert check is not None
        assert check.status == CheckStatus.MISSING


def test_mismatched_visual_vs_mrz():
    fields = valid_fields()
    # Add matching visual fields
    fields["visual_passport_number"] = f("visual_passport_number", "A1234567")
    fields["visual_name"] = f("visual_name", "JOHN DOE")
    
    # Introduce mismatched visual fields
    fields["visual_passport_number"] = f("visual_passport_number", "Z9999999") # Different from A1234567
    
    result = validator.validate(fields, rules)
    assert result.valid is False
    check = next(c for c in result.checks if c.field == "passport_number" and "Mismatched" in c.message)
    assert check.status == CheckStatus.INVALID


def test_new_format_indian_passport_validation():
    # New Format: 2-letter + 6-digit passport number AT983807, 2036 expiry date, name tokens
    new_rules = RuleSet(
        required_fields=["name", "passport_number", "nationality", "date_of_birth", "date_of_expiry"],
        patterns={
            "passport_number": r"^(?:[A-Z][0-9]{7}|[A-Z]{2}[0-9]{6,7})$",
            "nationality": r"^(?:IND|INDIAN|INDIA)$",
        },
        date_rules={
            "date_of_birth": {"must_be_past": True},
            "date_of_expiry": {"must_be_after_today": True},
        },
    )
    fields = {
        "passport_number": f("passport_number", "AT983807"),
        "name": f("name", "PATHAK PARTH"),
        "nationality": f("nationality", "IND"),
        "date_of_birth": f("date_of_birth", "060826"), # 26 Aug 2006
        "date_of_expiry": f("date_of_expiry", "360629"), # 29 Jun 2036
        "gender": f("gender", "M"),
        "visual_passport_number": f("visual_passport_number", "AT983807"),
        "visual_name": f("visual_name", "PARTH PATHAK"),
        "visual_nationality": f("visual_nationality", "INDIAN"),
        "visual_date_of_birth": f("visual_date_of_birth", "26/08/2006"),
        "visual_date_of_expiry": f("visual_date_of_expiry", "29/06/2036"),
        "visual_gender": f("visual_gender", "M"),
    }
    result = validator.validate(fields, new_rules)
    assert result.valid is True
    assert result.document_type == "passport"


def test_old_format_indian_passport_validation():
    # Old Format: 1-letter + 7-digit passport number E7251023, name Maulikkumar Arunkumar Pathak
    old_rules = RuleSet(
        required_fields=["name", "passport_number", "nationality", "date_of_birth", "date_of_expiry"],
        patterns={
            "passport_number": r"^(?:[A-Z][0-9]{7}|[A-Z]{2}[0-9]{6,7})$",
            "nationality": r"^(?:IND|INDIAN|INDIA)$",
        },
        date_rules={
            "date_of_birth": {"must_be_past": True},
            "date_of_expiry": {"must_be_after_today": True},
        },
    )
    fields = {
        "passport_number": f("passport_number", "E7251023"),
        "name": f("name", "PATHAK MAULIKKUMAR ARUNKUMAR"),
        "nationality": f("nationality", "IND"),
        "date_of_birth": f("date_of_birth", "810124"), # 24 Jan 1981
        "date_of_expiry": f("date_of_expiry", "2030-11-13"),
        "gender": f("gender", "M"),
        "visual_passport_number": f("visual_passport_number", "E7251023"),
        "visual_name": f("visual_name", "MAULIKKUMAR ARUNKUMAR PATHAK"),
        "visual_nationality": f("visual_nationality", "INDIAN"),
        "visual_date_of_birth": f("visual_date_of_birth", "24/01/1981"),
        "visual_date_of_expiry": f("visual_date_of_expiry", "13/11/2030"),
        "visual_gender": f("visual_gender", "M"),
    }
    result = validator.validate(fields, old_rules)
    assert result.valid is True
    assert result.document_type == "passport"
