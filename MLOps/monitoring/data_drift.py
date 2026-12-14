import json

import numpy as np
import pandas as pd

from scipy.stats import (
    ks_2samp,
    chi2_contingency,
    fisher_exact
)


NUMERIC_COLUMNS = [
    "imc",
    "edad"
]


def detect_numeric_drift(reference, current, alpha):

    statistic, p_value = ks_2samp(
        reference,
        current
    )

    return {
        "statistic": float(statistic),
        "p_value": float(p_value),
        "drift": bool(p_value < alpha)
    }


def detect_categorical_drift(reference, current, alpha):

    categories = sorted(
        set(reference.dropna()) |
        set(current.dropna())
    )

    ref_counts = reference.value_counts().reindex(
        categories,
        fill_value=0
    )

    cur_counts = current.value_counts().reindex(
        categories,
        fill_value=0
    )

    contingency = np.array([
        ref_counts.values,
        cur_counts.values
    ])

    contingency = contingency[
        :,
        contingency.sum(axis=0) > 0
    ]

    if contingency.shape[1] < 2:
        return {
            "statistic": 0.0,
            "p_value": 1.0,
            "drift": False
        }

    expected = chi2_contingency(
        contingency
    ).expected_freq

    if (
        contingency.shape == (2, 2)
        and np.any(expected < 5)
    ):
        statistic, p_value = fisher_exact(
            contingency
        )

    elif np.any(expected < 5):
        raise ValueError(
            "Frecuencias esperadas insuficientes "
            "para aplicar chi-cuadrado"
        )

    else:
        statistic, p_value, _, _ = chi2_contingency(
            contingency
        )

    return {
        "statistic": float(statistic),
        "p_value": float(p_value),
        "drift": bool(p_value < alpha)
    }


def detect_data_drift(reference, current):

    columns = [
        column
        for column in reference.columns
        if column in current.columns
        and column != "categoria"
    ]

    if not columns:
        raise ValueError(
            "No existen columnas comunes para comparar"
        )

    alpha = 0.05 / len(columns)

    results = {}

    for column in columns:

        ref = reference[column].dropna()
        cur = current[column].dropna()

        if ref.empty or cur.empty:
            raise ValueError(
                f"La variable {column} no tiene datos suficientes"
            )

        if column in NUMERIC_COLUMNS:

            result = detect_numeric_drift(
                ref,
                cur,
                alpha
            )

        else:

            result = detect_categorical_drift(
                ref.astype(str),
                cur.astype(str),
                alpha
            )

        results[column] = result

    detected = any(
        item["drift"]
        for item in results.values()
    )

    return {
        "status": "FAIL" if detected else "PASS",
        "alpha_adjusted": alpha,
        "variables": results
    }