import pandas as pd

from sklearn.metrics import f1_score


def evaluate_batches(
    model,
    batches,
    baseline_f1,
    threshold_drop=0.10,
    consecutive_required=3
):

    threshold = baseline_f1 * (
        1 - threshold_drop
    )

    consecutive = 0

    results = []

    for index, batch in enumerate(
        batches,
        start=1
    ):

        X = batch["X"]

        y = batch["y"]

        predictions = model.predict(X)

        score = f1_score(
            y,
            predictions,
            average="weighted",
            zero_division=0
        )

        if score < threshold:

            consecutive += 1

        else:

            consecutive = 0

        alert = (
            consecutive >= consecutive_required
        )

        results.append({
            "batch": index,
            "f1_weighted": float(score),
            "threshold": float(threshold),
            "consecutive_failures": consecutive,
            "retraining_alert": bool(alert)
        })

    return pd.DataFrame(
        results
    )