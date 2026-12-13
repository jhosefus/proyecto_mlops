import httpx
from fastapi import HTTPException

from .settings import settings


async def send_mfa_email(destination: str, code: str) -> None:
    if not settings.brevo_api_key or not settings.email_from:
        raise HTTPException(503, "Brevo no está configurado")

    payload = {
        "sender": {"email": settings.email_from},
        "to": [{"email": destination}],
        "subject": "Código de acceso BolFitness",
        "htmlContent": (
            f"<p>Tu código de acceso es <strong>{code}</strong>.</p>"
            f"<p>Expira en 10 minutos.</p>"
        ),
    }

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={
                "api-key": settings.brevo_api_key,
                "content-type": "application/json",
            },
            json=payload,
        )

    if response.status_code >= 300:
        raise HTTPException(502, "no fue posible enviar el código MFA")


async def send_temporary_password_email(destination: str, temp_password: str, recipient_name: str = "") -> None:
    if not settings.brevo_api_key or not settings.email_from:
        # Brevo no configurado en entorno local/test
        print(f"[EMAIL MOCK] Contraseña temporal para {destination}: {temp_password}")
        return

    greeting = f"Hola {recipient_name}," if recipient_name else "Hola,"
    payload = {
        "sender": {"name": "Bolivia Fitness", "email": settings.email_from},
        "to": [{"email": destination, "name": recipient_name or destination}],
        "subject": "Tu contraseña temporal de acceso - Bolivia Fitness",
        "htmlContent": (
            f"<div style='font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #eaeaea; border-radius: 8px; background: #fffdfb;'>"
            f"<h2 style='color: #171614; margin-top: 0;'>¡Bienvenido a Bolivia Fitness!</h2>"
            f"<p style='color: #555; font-size: 15px;'>{greeting}</p>"
            f"<p style='color: #555; font-size: 14px;'>Se ha creado tu cuenta en nuestro sistema. Para ingresar, utiliza la siguiente contraseña temporal autogenerada:</p>"
            f"<div style='background: #f4f0e8; padding: 14px 20px; border-radius: 6px; text-align: center; margin: 20px 0; font-size: 20px; font-weight: bold; letter-spacing: 2px; color: #ff6255;'>"
            f"{temp_password}"
            f"</div>"
            f"<p style='color: #777; font-size: 13px; line-height: 1.5;'>Por razones de seguridad, <strong>deberás cambiar esta contraseña de forma obligatoria la primera vez que inicies sesión</strong> antes de acceder a tu panel.</p>"
            f"<hr style='border: none; border-top: 1px solid #eee; margin: 20px 0;'/>"
            f"<p style='color: #999; font-size: 11px; margin-bottom: 0;'>Equipo de Seguridad — Bolivia Fitness</p>"
            f"</div>"
        ),
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={
                    "api-key": settings.brevo_api_key,
                    "content-type": "application/json",
                },
                json=payload,
            )
            if response.status_code >= 300:
                print(f"[EMAIL ERROR] Brevo respondió con código {response.status_code}: {response.text}")
    except Exception as exc:
        print(f"[EMAIL EXCEPTION] No se pudo enviar el correo de contraseña temporal: {exc}")


async def send_purchase_confirmation_email(app, email: str | None, context: dict) -> None:
    """Enviar correo de confirmación de compra con detalles y puntos ganados.
    
    Contexto esperado:
    - titulo: str
    - fecha_compra: str (formato ISO)
    - productos: list[dict] con nombre, precio, cantidad, subtotal
    - total: float
    - puntos_ganados: int
    - codigo_compra: str (código único de la compra)
    """
    if not settings.brevo_api_key or not settings.email_from:
        # Brevo no configurado en entorno local/test
        print(f"[EMAIL MOCK] Compra confirmada (email no enviado - Brevo no configurado):")
        print(f"  Email: {email}")
        print(f"  Contexto: {context}")
        return

    # Formatear productos para el email
    productos_html = ""
    for prod in context.get("productos", []):
        subtotal = prod.get("subtotal", 0)
        productos_html += f"""
        <div style="margin: 8px 0; padding: 8px; background: #f9f9f9; border-radius: 4px;">
            <strong>{prod['nombre']}</strong> 
            - Cantidad: {prod.get('cantidad', 1)} 
            - Precio: Bs. {prod['precio']:.2f} 
            - Subtotal: Bs. {subtotal:.2f}
        </div>"""

    # Puntos por unidad vendida (5-10 según el producto).
    puntos = context.get("puntos_ganados", 0) or 0
    puntos_texto = f"{puntos} puntos" if puntos > 0 else "0 puntos"
    if puntos > 0:
        puntos_texto = f"{puntos} puntos (según las unidades compradas)"

    descuento_monto = context.get("descuento_monto", 0) or 0
    descuento_html = ""
    if descuento_monto > 0:
        descuento_html = (
            f"<p style='color: #15803d; font-size: 14px; margin: 8px 0;'>"
            f"Descuento por canje de puntos: -{context.get('descuento_porcentaje', 0)}% "
            f"(Bs. {descuento_monto:.2f})</p>"
        )

    greeting = f"Hola," if not context.get("recipient_name") else f"Hola {context['recipient_name']},"

    payload = {
        "sender": {"name": "Bolivia Fitness", "email": settings.email_from},
        "to": [{"email": email, "name": context.get("recipient_name") or email}],
        "subject": context.get("titulo", "Confirmación de compra - Bolivia Fitness"),
        "htmlContent": (
            f"<div style='font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #eaeaea; border-radius: 8px; background: #fffdfb;'>"
            f"<h2 style='color: #171614; margin-top: 0;'>{context.get('titulo', 'Confirmación de compra')}</h2>"
            f"<p style='color: #555; font-size: 15px;'>{greeting}</p>"
            f"<p style='color: #555; font-size: 14px;'>Fecha de compra: {context.get('fecha_compra', 'N/A')}</p>"
            f"{productos_html}"
            f"<div style='margin: 20px 0; padding: 12px; background: #e8f4fd; border-radius: 4px; border: 1px solid #b3e5fc;'>"
            f"<p style='margin: 0; font-size: 14px; color: #171614;'><strong>Total: Bs. {context.get('total', 0):.2f}</strong></p>"
            f"</div>"
            f"<p style='color: #555; font-size: 14px; margin: 16px 0;'>Puntos ganados: {puntos_texto}</p>"
            f"{descuento_html}"
            f"<p style='color: #555; font-size: 14px; margin: 8px 0;'>Código único de compra: <strong>{context.get('codigo_compra', 'N/A')}</strong></p>"
            f"<hr style='border: none; border-top: 1px solid #eee; margin: 20px 0;'/>"
            f"<p style='color: #999; font-size: 11px; margin-bottom: 0;'>Equipo de Bolivia Fitness</p>"
            f"</div>"
        ),
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                "https://api.brevo.com/v3/smtp/email",
                headers={
                    "api-key": settings.brevo_api_key,
                    "content-type": "application/json",
                },
                json=payload,
            )
            if response.status_code >= 300:
                print(f"[EMAIL ERROR] Brevo respondió con código {response.status_code}: {response.text}")
    except Exception as exc:
        print(f"[EMAIL EXCEPTION] No se pudo enviar el correo de confirmación de compra: {exc}")
