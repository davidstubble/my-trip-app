import React, { useEffect, useRef, useState } from "react";
import { Chart } from "react-google-charts";
import "./App.css";

// Helper to dynamically load Google Maps JS API
function loadGoogleMapsApi(apiKey, libraries = []) {
  return new Promise((resolve, reject) => {
    if (window.google && window.google.maps) {
      resolve(window.google);
      return;
    }
    const scriptId = "google-maps-script";
    if (document.getElementById(scriptId)) {
      const interval = setInterval(() => {
        if (window.google && window.google.maps) {
          clearInterval(interval);
          resolve(window.google);
        }
      }, 100);
      return;
    }
    const script = document.createElement("script");
    script.id = scriptId;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=${libraries.join(",")}`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.google);
    script.onerror = reject;
    document.body.appendChild(script);
  });
}

export default function App() {
  const mapRef = useRef(null);
  const originRef = useRef(null);
  const destinationRef = useRef(null);
  const waypointInputRef = useRef(null);
  const clickedMarkerRef = useRef(null);

  const [map, setMap] = useState(null);
  const [directionsRenderer, setDirectionsRenderer] = useState(null);
  const [waypoints, setWaypoints] = useState([]);
  const [elevationData, setElevationData] = useState([]);
  const [elevationSamples, setElevationSamples] = useState([]); // NEW
  const [userPosition, setUserPosition] = useState(null);
  const [userMarker, setUserMarker] = useState(null);
  const [watchId, setWatchId] = useState(null);
  const [routeSegments, setRouteSegments] = useState([]);
  const [legs, setLegs] = useState([]);
  const [directionsSteps, setDirectionsSteps] = useState([]);
  const [clickedElevation, setClickedElevation] = useState(null);
  const [gradeWarning, setGradeWarning] = useState(false);
  const [scrubIndex, setScrubIndex] = useState(null);

  // Replace with your actual API key!
  const GOOGLE_MAPS_API_KEY = "AIzaSyDL1PN8ia010YIewY8nUp21XVjRkxf2SiI";

  // Initialize map and autocomplete inputs
  useEffect(() => {
    let originAutocomplete, destinationAutocomplete, waypointAutocomplete;

    loadGoogleMapsApi(GOOGLE_MAPS_API_KEY, ["places", "geometry"])
      .then(() => {
        const m = new window.google.maps.Map(mapRef.current, {
          center: { lat: 35.0844, lng: -106.6504 },
          zoom: 6,
          mapTypeId: "terrain",
        });
        setMap(m);

        const dr = new window.google.maps.DirectionsRenderer({ map: m });
        setDirectionsRenderer(dr);

        // Autocomplete
        originAutocomplete = new window.google.maps.places.Autocomplete(
          originRef.current,
          { fields: ["place_id", "geometry", "formatted_address"] }
        );
        originAutocomplete.setFields(["place_id", "formatted_address"]);

        destinationAutocomplete = new window.google.maps.places.Autocomplete(
          destinationRef.current,
          { fields: ["place_id", "geometry", "formatted_address"] }
        );
        destinationAutocomplete.setFields(["place_id", "formatted_address"]);

        waypointAutocomplete = new window.google.maps.places.Autocomplete(
          waypointInputRef.current,
          { fields: ["place_id", "geometry", "formatted_address"] }
        );
      })
      .catch(() => {
        alert("Failed to load Google Maps API. Check your API key and network.");
      });

    // Cleanup on unmount
    return () => {
      if (window.google && window.google.maps && window.google.maps.event) {
        if (originAutocomplete)
          window.google.maps.event.clearInstanceListeners(originRef.current);
        if (destinationAutocomplete)
          window.google.maps.event.clearInstanceListeners(destinationRef.current);
        if (waypointAutocomplete)
          window.google.maps.event.clearInstanceListeners(waypointInputRef.current);
      }
    };
    // eslint-disable-next-line
  }, []);

  // GPS tracking toggle and user marker
  useEffect(() => {
    if (!map || !userPosition) return;
    if (userMarker) {
      userMarker.setPosition(userPosition);
    } else {
      const marker = new window.google.maps.Marker({
        position: userPosition,
        map,
        icon: "https://maps.google.com/mapfiles/ms/icons/blue-dot.png",
        title: "Your Location",
      });
      setUserMarker(marker);
    }
  }, [userPosition, map]);

  const toggleTracking = () => {
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      setWatchId(null);
      setUserPosition(null);
      if (userMarker) {
        userMarker.setMap(null);
        setUserMarker(null);
      }
    } else {
      if (!navigator.geolocation) {
        alert("Geolocation not supported by your browser.");
        return;
      }
      const id = navigator.geolocation.watchPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          setUserPosition({ lat: latitude, lng: longitude });
        },
        (err) => {
          alert("Geolocation error: " + err.message);
          setWatchId(null);
        },
        { enableHighAccuracy: true }
      );
      setWatchId(id);
    }
  };

  // Add waypoint from input
  const addWaypoint = () => {
    const loc = waypointInputRef.current.value.trim();
    if (!loc) return alert("Please enter a location for waypoint");
    setWaypoints((prev) => [...prev, { location: loc, stopover: true }]);
    waypointInputRef.current.value = "";
  };

  // Drag-and-drop waypoints (simple up/down)
  const moveWaypoint = (idx, dir) => {
    setWaypoints((wps) => {
      const newWps = [...wps];
      const swapIdx = idx + dir;
      if (swapIdx < 0 || swapIdx >= newWps.length) return newWps;
      [newWps[idx], newWps[swapIdx]] = [newWps[swapIdx], newWps[idx]];
      return newWps;
    });
  };

  // Remove waypoint
  const removeWaypoint = (idx) => {
    setWaypoints((wps) => wps.filter((_, i) => i !== idx));
  };

  // Calculate route and elevation
  const calculateRoute = () => {
    if (!map || !directionsRenderer || !window.google) return;

    const origin = originRef.current.value.trim() || "Clovis, NM";
    const destination = destinationRef.current.value.trim() || "Sacramento, CA";

    const directionsService = new window.google.maps.DirectionsService();

    directionsService.route(
      {
        origin,
        destination,
        waypoints,
        travelMode: window.google.maps.TravelMode.DRIVING,
        optimizeWaypoints: false,
      },
      (result, status) => {
        if (status === "OK") {
          directionsRenderer.setDirections(result);

          // Elevation along route
          const path = result.routes[0].overview_path;
          const elevationService = new window.google.maps.ElevationService();

          elevationService.getElevationAlongPath(
            { path, samples: 256 },
            (results, elevStatus) => {
              if (elevStatus === "OK") {
                // Build elevation samples with LatLngs
                const elevationSamples = results.map((point, i) => ({
                  latLng: path[Math.floor(i * (path.length - 1) / (results.length - 1))],
                  elevation: point.elevation * 3.28084,
                }));
                setElevationSamples(elevationSamples);

                const chartData = [["Sample", "Elevation (ft)"]];
                elevationSamples.forEach((sample, i) => {
                  chartData.push([i, sample.elevation]);
                });
                setElevationData(chartData);

                // Calculate grades for route segments (optional, for table)
                const segments = [];
                let warning = false;
                for (let i = 1; i < elevationSamples.length; i++) {
                  const sample1 = elevationSamples[i - 1];
                  const sample2 = elevationSamples[i];
                  const elev1 = sample1.elevation;
                  const elev2 = sample2.elevation;
                  const distFeet = window.google.maps.geometry.spherical.computeDistanceBetween(
                    sample1.latLng,
                    sample2.latLng
                  ) * 3.28084;
                  const elevChange = elev2 - elev1;
                  const slopePercent = distFeet === 0 ? 0 : (elevChange / distFeet) * 100;
                  if (slopePercent > 10) warning = true;
                  segments.push({
                    index: i,
                    distFeet,
                    elevChange,
                    slopePercent,
                    latLng: sample1.latLng,
                  });
                }
                setRouteSegments(segments);
                setGradeWarning(warning);
              } else {
                alert("Elevation request failed due to " + elevStatus);
              }
            }
          );

          // Directions legs and steps
          setLegs(result.routes[0].legs);
          // Flatten all steps for live directions
          setDirectionsSteps(
            result.routes[0].legs.flatMap((leg) => leg.steps.map((step) => step.instructions.replace(/<[^>]+>/g, "")))
          );
        } else {
          alert("Directions request failed due to " + status);
        }
      }
    );
  };

  // Helper: Find closest elevation sample to a LatLng (by map distance)
  function getClosestElevationSampleIndex(latLng) {
    if (!elevationSamples.length) return null;
    let minDist = Infinity;
    let minIdx = 0;
    for (let i = 0; i < elevationSamples.length; i++) {
      const sample = elevationSamples[i];
      const d = window.google.maps.geometry.spherical.computeDistanceBetween(
        latLng,
        sample.latLng
      );
      if (d < minDist) {
        minDist = d;
        minIdx = i;
      }
    }
    return minIdx;
  }

  // --- Map click: show yellow marker, sync slider, show elevation/grade at closest elevation sample ---
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("click", (e) => {
      // Yellow marker at clicked point
      if (clickedMarkerRef.current) {
        clickedMarkerRef.current.setPosition(e.latLng);
      } else {
        const marker = new window.google.maps.Marker({
          position: e.latLng,
          map,
          icon: "https://maps.google.com/mapfiles/ms/icons/yellow-dot.png",
          title: "Clicked Point",
        });
        clickedMarkerRef.current = marker;
      }

      // Find closest elevation sample (by map distance)
      const idx = getClosestElevationSampleIndex(e.latLng);
      if (idx != null) setScrubIndex(idx);

      // Elevation at clicked point (not route)
      const elevationService = new window.google.maps.ElevationService();
      elevationService.getElevationForLocations(
        { locations: [e.latLng] },
        (results, status) => {
          if (status === "OK" && results[0]) {
            setClickedElevation({
              latLng: e.latLng,
              elevation: results[0].elevation * 3.28084, // feet
            });
          }
        }
      );
    });
    return () => window.google.maps.event.removeListener(listener);
  }, [map, elevationSamples]);

  // --- Show green marker for scrubbed point on elevation sample ---
  useEffect(() => {
    if (!map || !elevationSamples.length || scrubIndex == null) return;
    const sample = elevationSamples[scrubIndex];
    if (!sample) return;
    if (!window.scrubMarker) {
      window.scrubMarker = new window.google.maps.Marker({
        position: sample.latLng,
        map,
        icon: "https://maps.google.com/mapfiles/ms/icons/green-dot.png",
        title: "Scrubbed Point",
      });
    } else {
      window.scrubMarker.setPosition(sample.latLng);
      window.scrubMarker.setMap(map);
    }
    return () => {
      if (window.scrubMarker) window.scrubMarker.setMap(null);
    };
  }, [scrubIndex, map, elevationSamples]);

  // --- Show red marker for closest elevation sample to last click ---
  useEffect(() => {
    if (!map || scrubIndex == null || !elevationSamples.length) return;
    const sample = elevationSamples[scrubIndex];
    if (!sample) return;
    if (!window.routeHighlightMarker) {
      window.routeHighlightMarker = new window.google.maps.Marker({
        position: sample.latLng,
        map,
        icon: "https://maps.google.com/mapfiles/ms/icons/red-dot.png",
        title: "Closest Route Point",
      });
    } else {
      window.routeHighlightMarker.setPosition(sample.latLng);
      window.routeHighlightMarker.setMap(map);
    }
    return () => {
      if (window.routeHighlightMarker) window.routeHighlightMarker.setMap(null);
    };
  }, [scrubIndex, map, elevationSamples]);

  // Helper to get grade at a given index
  const getGradeAtIndex = (idx) => {
    if (!routeSegments.length || idx == null || idx < 1 || idx > routeSegments.length) return null;
    return routeSegments[idx - 1].slopePercent;
  };

  // --- Chart highlight logic ---
  const chartHighlightIndex = scrubIndex;

  return (
    <div>
      <div className="controls">
        <div style={{ marginBottom: 8 }}>
          <label>
            Origin:{" "}
            <input
              type="text"
              placeholder="Enter origin"
              ref={originRef}
              style={{ width: 250 }}
              defaultValue="Clovis, NM"
            />
          </label>
        </div>
        <div style={{ marginBottom: 8 }}>
          <label>
            Destination:{" "}
            <input
              type="text"
              placeholder="Enter destination"
              ref={destinationRef}
              style={{ width: 250 }}
              defaultValue="Sacramento, CA"
            />
          </label>
        </div>
        <div style={{ marginBottom: 8 }}>
          <label>
            Add Waypoint:{" "}
            <input
              type="text"
              placeholder="Waypoint location"
              ref={waypointInputRef}
              style={{ width: 250 }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addWaypoint();
                }
              }}
            />
          </label>
          <button onClick={addWaypoint} style={{ marginLeft: 8 }}>
            Add
          </button>
        </div>

        {waypoints.length > 0 && (
          <div style={{ marginBottom: 8 }}>
            <strong>Waypoints:</strong>{" "}
            {waypoints.map((wp, i) => (
              <span key={i} style={{ marginRight: 10 }}>
                {wp.location}{" "}
                <button onClick={() => moveWaypoint(i, -1)} disabled={i === 0}>
                  ↑
                </button>
                <button onClick={() => moveWaypoint(i, 1)} disabled={i === waypoints.length - 1}>
                  ↓
                </button>
                <button onClick={() => removeWaypoint(i)}>×</button>
              </span>
            ))}
          </div>
        )}

        <button onClick={calculateRoute} style={{ marginRight: 10 }}>
          Calculate Route
        </button>
        <button onClick={toggleTracking}>
          {watchId !== null ? "Stop GPS Tracking" : "Start GPS Tracking"}
        </button>

        {userPosition && (
          <div style={{ marginTop: 10 }}>
            📍 Lat: {userPosition.lat.toFixed(5)}, Lng: {userPosition.lng.toFixed(5)}
          </div>
        )}
      </div>

      <div ref={mapRef} className="map"></div>

      {clickedElevation && (
        <div style={{ margin: "10px 0", color: "#444" }}>
          <b>Clicked Point:</b> Lat: {clickedElevation.latLng.lat().toFixed(5)}, Lng: {clickedElevation.latLng.lng().toFixed(5)}, Elevation: {clickedElevation.elevation.toFixed(1)} ft
        </div>
      )}

      {elevationData.length > 1 && (
        <Chart
          width={"100%"}
          height={"300px"}
          chartType="LineChart"
          loader={<div>Loading Chart...</div>}
          data={elevationData}
          options={{
            hAxis: { title: "Sample" },
            vAxis: { title: "Elevation (ft)" },
            legend: "none",
            curveType: "function",
            series: {
              0: {
                color: "#3366cc",
              },
            },
          }}
          chartEvents={
            chartHighlightIndex != null
              ? [
                  {
                    eventName: "ready",
                    callback: ({ chartWrapper }) => {
                      const chart = chartWrapper.getChart();
                      if (chartHighlightIndex != null)
                        chart.setSelection([{ row: chartHighlightIndex, column: 1 }]);
                    },
                  },
                ]
              : []
          }
        />
      )}

      {elevationData.length > 1 && (
        <div style={{ margin: "10px 0" }}>
          <input
            type="range"
            min={0}
            max={elevationData.length - 2}
            value={scrubIndex ?? 0}
            onChange={e => setScrubIndex(Number(e.target.value))}
            style={{ width: "100%" }}
          />
          {scrubIndex != null && elevationSamples[scrubIndex] && (
            <div>
              <b>Route Point:</b> Elevation: {elevationSamples[scrubIndex].elevation.toFixed(1)} ft,
              {routeSegments[scrubIndex - 1] && (
                <> Grade: {getGradeAtIndex(scrubIndex)?.toFixed(2) ?? "N/A"}%</>
              )}
            </div>
          )}
        </div>
      )}

      {gradeWarning && (
        <div style={{ color: "red", fontWeight: "bold", margin: "10px 0" }}>
          ⚠️ Warning: Dangerous grade detected on this route!
        </div>
      )}

      {routeSegments.length > 0 && (
        <div className="segments-info">
          <h3>Route Segment Details</h3>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Distance (ft)</th>
                <th>Elevation Change (ft)</th>
                <th>Slope (%)</th>
              </tr>
            </thead>
            <tbody>
              {routeSegments.map(
                ({ index, distFeet, elevChange, slopePercent }) => (
                  <tr key={index}>
                    <td>{index}</td>
                    <td>{distFeet.toFixed(1)}</td>
                    <td>{elevChange.toFixed(1)}</td>
                    <td
                      style={{
                        color:
                          slopePercent > 10
                            ? "red"
                            : slopePercent > 5
                            ? "orange"
                            : "green",
                      }}
                    >
                      {slopePercent.toFixed(2)}
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
          <small>
            Slope % = (Elevation Change ÷ Horizontal Distance) × 100
          </small>
        </div>
      )}

      {legs.length > 0 && (
        <div style={{ margin: "10px 0" }}>
          <h3>Distance/Time to Waypoints & Destination</h3>
          <ul>
            {legs.map((leg, i) => (
              <li key={i}>
                To {i < waypoints.length ? waypoints[i].location : "Destination"}:{" "}
                {leg.distance.text}, {leg.duration.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {directionsSteps.length > 0 && (
        <div style={{ margin: "10px 0" }}>
          <h3>Live Directions</h3>
          <ol>
            {directionsSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}