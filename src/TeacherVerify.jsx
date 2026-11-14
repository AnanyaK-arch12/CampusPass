
import { useState } from "react";

const API_URL = "https://campuspass-oitp.onrender.com";

function TeacherVerify() {
    const params = new URLSearchParams(window.location.search);

    const pairId = params.get("pair");
    const phoneSecret = params.get("key");

    const [loading, setLoading] = useState(false);
    const [status, setStatus] = useState(
        "Ready to verify teacher location."
    );
    const [accuracy, setAccuracy] = useState(null);
    const [completed, setCompleted] = useState(false);

    const verifyLocation = () => {
        if (!pairId || !phoneSecret) {
            setStatus("Invalid pairing QR. Please scan a new QR code.");
            return;
        }

        if (!navigator.geolocation) {
            setStatus("Location services are not supported by this browser.");
            return;
        }

        setLoading(true);
        setStatus("Getting your phone's GPS location...");
        setAccuracy(null);

        navigator.geolocation.getCurrentPosition(
            async (position) => {
                try {
                    const teacherLat = position.coords.latitude;
                    const teacherLon = position.coords.longitude;
                    const teacherAccuracy = position.coords.accuracy;

                    setAccuracy(teacherAccuracy);

                    if (teacherAccuracy > 50) {
                        setStatus(
                            `GPS accuracy is too low (±${Math.round(teacherAccuracy)} m). Please move outdoors and try again.`
                        );
                        setLoading(false);
                        return;
                    }

                    setStatus("Verifying teacher location...");

                    const response = await fetch(
                        `${API_URL}/api/teacher-pairing/submit`,
                        {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json"
                            },
                            body: JSON.stringify({
                                pairId,
                                phoneSecret,
                                teacherLat,
                                teacherLon,
                                teacherAccuracy
                            })
                        }
                    );

                    const data = await response.json();

                    if (!response.ok) {
                        throw new Error(
                            data.message || "Teacher verification failed."
                        );
                    }

                    setCompleted(true);
                    setStatus(
                        "Teacher location verified successfully! Return to your laptop."
                    );

                } catch (error) {
                    setStatus(
                        error.message || "Could not connect to CampusPass."
                    );
                } finally {
                    setLoading(false);
                }
            },
            (error) => {
                if (error.code === 1) {
                    setStatus("Please allow location access on your phone.");
                } else if (error.code === 2) {
                    setStatus("Phone location is currently unavailable.");
                } else if (error.code === 3) {
                    setStatus("GPS request timed out. Please try again.");
                } else {
                    setStatus("Could not obtain your phone's GPS location.");
                }

                setLoading(false);
            },
            {
                enableHighAccuracy: true,
                timeout: 30000,
                maximumAge: 0
            }
        );
    };

    return (
        <main style={styles.container}>
            <section style={styles.card}>
                <h1 style={styles.title}>CampusPass</h1>

                <h2>Teacher Location Verification</h2>

                <p style={styles.description}>
                    Verify your location using your phone to generate
                    the attendance QR code on your laptop.
                </p>

                {accuracy !== null && (
                    <p style={styles.accuracy}>
                        GPS accuracy: ±{Math.round(accuracy)} metres
                    </p>
                )}

                <p
                    role="status"
                    aria-live="polite"
                    style={styles.status}
                >
                    {status}
                </p>

                {!completed && (
                    <button
                        type="button"
                        onClick={verifyLocation}
                        disabled={loading || !pairId || !phoneSecret}
                        style={{
                            ...styles.button,
                            opacity: loading ? 0.6 : 1
                        }}
                    >
                        {loading
                            ? "Verifying..."
                            : "Verify My Location"}
                    </button>
                )}

                {completed && (
                    <div style={styles.success}>
                        Teacher GPS verified!
                        <p>
                            Return to your laptop. Your attendance QR
                            will appear there automatically.
                        </p>
                    </div>
                )}

                <p style={styles.note}>
                    CampusPass requires GPS accuracy of 50 metres
                    or better.
                </p>
            </section>
        </main>
    );
}

const styles = {
    container: {
        minHeight: "100vh",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        padding: "20px",
        background: "#f3f4f6",
        fontFamily: "Arial, sans-serif"
    },
    card: {
        width: "100%",
        maxWidth: "420px",
        padding: "28px",
        borderRadius: "14px",
        background: "#ffffff",
        textAlign: "center",
        boxShadow: "0 4px 18px rgba(0,0,0,0.08)"
    },
    title: {
        color: "#2563eb",
        marginBottom: "24px"
    },
    description: {
        color: "#555",
        lineHeight: 1.6
    },
    accuracy: {
        fontWeight: "bold",
        color: "#2563eb"
    },
    status: {
        padding: "12px",
        marginTop: "20px",
        background: "#f3f4f6",
        borderRadius: "8px",
        lineHeight: 1.5
    },
    button: {
        width: "100%",
        padding: "14px",
        marginTop: "16px",
        border: "none",
        borderRadius: "8px",
        background: "#2563eb",
        color: "#ffffff",
        fontSize: "16px",
        fontWeight: "bold",
        cursor: "pointer"
    },
    success: {
        marginTop: "20px",
        padding: "16px",
        borderRadius: "8px",
        background: "#dcfce7",
        color: "#166534",
        fontWeight: "bold",
        lineHeight: 1.6
    },
    note: {
        marginTop: "24px",
        fontSize: "13px",
        color: "#777"
    }
};

export default TeacherVerify;
