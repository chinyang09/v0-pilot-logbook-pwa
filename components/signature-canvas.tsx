"use client";

import { formatStamp } from "@/lib/utils/date"
import { useRef, useState, useEffect, useCallback, useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChoicePicker } from "@/components/ui/option-menu";
import { Trash2, Check, PenLine, UserCheck, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { likelySigner } from "@/lib/utils/signer";
import type {
  SignaturePoint,
  SignatureStroke,
  FlightSignature,
  SignerRole,
} from "@/lib/db";
import {
  prepareSignatureForStorage,
  renderSignatureCentered,
  migrateToVectorSignature,
  isVectorSignature,
} from "@/lib/utils/signature-vector";

// Crew member available for selection in signature
export interface SignatureCrewMember {
  id: string;
  name: string;
  role: SignerRole;
  licenseNumber?: string;
  /** The pilot whose logbook this is (`likelySigner`). */
  self?: boolean;
}

interface SignatureCanvasProps {
  onSave: (signature: FlightSignature) => void;
  onLicenseUpdate?: (crewId: string, licenseNumber: string) => void;
  initialSignature?: FlightSignature | null;
  flightCrew?: SignatureCrewMember[];
  disabled?: boolean;
  /**
   * Height of the drawing surface. 120 inline; the full-screen signing dialog
   * hands it the room it actually has, because a signature drawn in a 120px
   * strip is a scribble — the stored strokes are normalised to their bounding
   * box, so a bigger surface is a more faithful signature, not just a bigger
   * one.
   */
  canvasHeight?: number;
  /** Fill the parent instead of sitting in a bordered card. */
  fill?: boolean;
}

export function SignatureCanvas({
  onSave,
  onLicenseUpdate,
  initialSignature,
  flightCrew = [],
  disabled = false,
  canvasHeight = 120,
  fill = false,
}: SignatureCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [strokes, setStrokes] = useState<SignatureStroke[]>(
    initialSignature?.strokes || []
  );
  /**
   * The stroke being drawn right now — a REF, not state.
   *
   * Drawing is the most latency-sensitive thing in the app, and this was the
   * one place paying for every pointer event: each move copied the whole
   * point array into new state, re-rendered the component, and redrew the
   * canvas — so the cost per point grew with the length of the stroke and the
   * line visibly fell behind the finger on a long signature.
   *
   * Points now accumulate here and the canvas is repainted once per FRAME
   * (see `scheduleDraw`). React sees one state update at the END of the
   * stroke instead of one per point. The painting itself is unchanged — a
   * few hundred line segments is nothing for a canvas; it was the render and
   * the forced layout/style reads around it that cost.
   */
  const currentStrokeRef = useRef<SignaturePoint[]>([]);
  const drawRafRef = useRef(0);
  /**
   * The canvas box and its resolved colour, taken once per stroke.
   *
   * `getBoundingClientRect` is a layout read and `getComputedStyle` forces a
   * style flush; both were happening on every single pointer move. Neither
   * can change while a finger is down on the canvas.
   */
  const strokeRectRef = useRef<DOMRect | null>(null);
  const strokeColorRef = useRef<string | null>(null);
  const strokeStartTime = useRef<number>(0);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const sizeRef = useRef({ width: 0, height: 0 });
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isLocked, setIsLocked] = useState(
    !!(initialSignature?.strokes && initialSignature.strokes.length > 0)
  );

  const [selectedCrewId, setSelectedCrewId] = useState<string>(
    // The captain, unless something says otherwise; changed at the top.
    initialSignature?.signerId || likelySigner(flightCrew)?.id || ""
  );
  const [licenseInput, setLicenseInput] = useState<string>("");
  const fieldId = useId();

  const selectedCrew = flightCrew.find((c) => c.id === selectedCrewId);

  // Initialize canvas size - re-run when crew is selected (container mounts)
  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const width = rect.width;
        const height = fill ? Math.max(120, Math.round(rect.height)) : canvasHeight;
        // Turned while it is being signed: what is drawn keeps its shape on
        // the new pad (its points are shares of the pad, and stretched).
        const was = sizeRef.current;
        if (was.width > 0 && (was.width !== width || was.height !== height)) {
          const k = Math.min(1, width / was.width, height / was.height);
          const fx = (was.width * k) / width;
          const fy = (was.height * k) / height;
          setStrokes((all) =>
            all.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p, x: p.x * fx, y: p.y * fy })) })),
          );
        }
        sizeRef.current = { width, height };
        setCanvasSize({ width, height });
      }
    };

    updateSize();
    // The pad's own box, not the window's resize: a turned phone lays the
    // dialog out again after that event.
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [selectedCrewId, isLocked, canvasHeight, fill]);

  // Draw all strokes on canvas
  // For locked/saved signatures: use vector rendering with aspect ratio preservation
  // For active drawing: use direct canvas rendering for real-time feedback
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Cached for the duration of a stroke — `getComputedStyle` forces a style
    // flush, and the colour cannot change mid-signature.
    const foregroundColor =
      strokeColorRef.current ?? (getComputedStyle(canvas).color || "#ffffff");

    // If locked and we have a saved signature, use aspect-preserving render
    if (isLocked && initialSignature && initialSignature.strokes.length > 0) {
      // Migrate old signatures to vector format if needed
      const vectorSignature = isVectorSignature(initialSignature)
        ? initialSignature
        : migrateToVectorSignature(initialSignature);

      renderSignatureCentered(ctx, vectorSignature, {
        strokeColor: foregroundColor,
        lineWidth: 2,
        padding: 0.08, // 8% padding
      });
      return;
    }

    // For active drawing, use direct canvas rendering
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = foregroundColor;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const allStrokes = [...strokes];
    const live = currentStrokeRef.current;
    if (live.length > 0) {
      allStrokes.push({ points: live, startTime: strokeStartTime.current });
    }

    for (const stroke of allStrokes) {
      if (stroke.points.length < 2) continue;

      ctx.beginPath();
      const firstPoint = stroke.points[0];
      ctx.moveTo(firstPoint.x * canvas.width, firstPoint.y * canvas.height);

      for (let i = 1; i < stroke.points.length; i++) {
        const point = stroke.points[i];
        if (point.pressure !== undefined) {
          ctx.lineWidth = 1 + point.pressure * 3;
        }
        ctx.lineTo(point.x * canvas.width, point.y * canvas.height);
      }
      ctx.stroke();
    }
    // The live stroke comes from a ref, so this deliberately does NOT re-run
    // when it changes — `scheduleDraw` drives those repaints explicitly.
  }, [strokes, isLocked, initialSignature]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas, canvasSize]);

  /** Repaint at most once per frame, however fast the pointer reports. */
  const scheduleDraw = useCallback(() => {
    if (drawRafRef.current) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = 0;
      redrawCanvas();
    });
  }, [redrawCanvas]);

  useEffect(
    () => () => {
      if (drawRafRef.current) cancelAnimationFrame(drawRafRef.current);
    },
    []
  );

  useEffect(() => {
    if (initialSignature?.strokes && initialSignature.strokes.length > 0) {
      setStrokes(initialSignature.strokes);
      setHasUnsavedChanges(false);
      setIsLocked(true);
      if (initialSignature.signerId) {
        setSelectedCrewId(initialSignature.signerId);
      }
    } else {
      setStrokes([]);
      setIsLocked(false);
    }
  }, [initialSignature]);

  const getPoint = useCallback(
    (
      e:
        | React.MouseEvent<HTMLCanvasElement>
        | React.TouchEvent<HTMLCanvasElement>
    ): SignaturePoint => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0, timestamp: 0 };

      // Cached at stroke start — a layout read per pointer move is exactly the
      // kind of work that makes a line trail the finger.
      const rect = strokeRectRef.current ?? canvas.getBoundingClientRect();
      let clientX: number;
      let clientY: number;
      let pressure: number | undefined;

      if ("touches" in e) {
        const touch = e.touches[0] || e.changedTouches[0];
        clientX = touch.clientX;
        clientY = touch.clientY;
        if ("force" in touch) {
          pressure = (touch as unknown as { force: number }).force;
        }
      } else {
        clientX = e.clientX;
        clientY = e.clientY;
        if ("pressure" in e.nativeEvent) {
          pressure = (e.nativeEvent as PointerEvent).pressure;
        }
      }

      return {
        x: (clientX - rect.left) / rect.width,
        y: (clientY - rect.top) / rect.height,
        pressure,
        timestamp: Date.now() - strokeStartTime.current,
      };
    },
    []
  );

  const handleStart = useCallback(
    (
      e:
        | React.MouseEvent<HTMLCanvasElement>
        | React.TouchEvent<HTMLCanvasElement>
    ) => {
      if (disabled || isLocked || !selectedCrewId) return;
      e.preventDefault();
      const canvas = canvasRef.current;
      // Take the box and the colour ONCE, here, and reuse them for the whole
      // stroke (see the refs' note).
      if (canvas) {
        strokeRectRef.current = canvas.getBoundingClientRect();
        strokeColorRef.current = getComputedStyle(canvas).color || "#ffffff";
      }
      setIsDrawing(true);
      strokeStartTime.current = Date.now();
      currentStrokeRef.current = [getPoint(e)];
    },
    [disabled, isLocked, selectedCrewId, getPoint]
  );

  const handleMove = useCallback(
    (
      e:
        | React.MouseEvent<HTMLCanvasElement>
        | React.TouchEvent<HTMLCanvasElement>
    ) => {
      if (!isDrawing || disabled || isLocked) return;
      e.preventDefault();
      // Push and repaint on the next frame — no state, no re-render, no copy
      // of every point drawn so far.
      currentStrokeRef.current.push(getPoint(e));
      scheduleDraw();
    },
    [isDrawing, disabled, isLocked, getPoint, scheduleDraw]
  );

  const handleEnd = useCallback(
    (
      e:
        | React.MouseEvent<HTMLCanvasElement>
        | React.TouchEvent<HTMLCanvasElement>
    ) => {
      if (!isDrawing) return;
      e.preventDefault();
      setIsDrawing(false);

      // Any queued frame is about to be superseded by the redraw that the
      // `strokes` update below triggers.
      if (drawRafRef.current) {
        cancelAnimationFrame(drawRafRef.current);
        drawRafRef.current = 0;
      }

      const live = currentStrokeRef.current;
      currentStrokeRef.current = [];
      strokeRectRef.current = null;
      strokeColorRef.current = null;

      // The stroke reaches React exactly once, here — not once per point.
      if (live.length > 1) {
        setStrokes((prev) => [
          ...prev,
          { points: live, startTime: strokeStartTime.current },
        ]);
        setHasUnsavedChanges(true);
      } else {
        // A tap that drew nothing still leaves the canvas showing the live
        // stroke from the last frame; `strokes` did not change, so nothing
        // else would repaint it.
        redrawCanvas();
      }
    },
    [isDrawing, redrawCanvas]
  );

  const handleClear = useCallback(() => {
    setStrokes([]);
    currentStrokeRef.current = [];
    setHasUnsavedChanges(false);
  }, []);

  const handleSave = useCallback(() => {
    if (strokes.length === 0 || !selectedCrewId) return;

    const licenseNumber =
      selectedCrew?.licenseNumber || licenseInput || undefined;

    if (licenseInput && selectedCrewId && onLicenseUpdate) {
      onLicenseUpdate(selectedCrewId, licenseInput);
    }

    // Prepare signature with vector normalization
    // This computes bounds, normalizes strokes, and calculates aspect ratio
    const {
      strokes: normalizedStrokes,
      bounds,
      aspectRatio,
    } = prepareSignatureForStorage(
      strokes,
      canvasSize.width,
      canvasSize.height
    );

    const signature: FlightSignature = {
      strokes: normalizedStrokes,
      bounds,
      aspectRatio,
      canvasWidth: canvasSize.width, // Keep for backward compatibility
      canvasHeight: canvasSize.height,
      capturedAt: Date.now(),
      signerId: selectedCrewId,
      signerRole: selectedCrew?.role,
      signerName: selectedCrew?.name,
      signerLicenseNumber: licenseNumber,
    };

    onSave(signature);
    setHasUnsavedChanges(false);
    setIsLocked(true);
  }, [
    strokes,
    canvasSize,
    selectedCrewId,
    selectedCrew,
    licenseInput,
    onLicenseUpdate,
    onSave,
  ]);

  // The pad for a new signature. The one on the flight stays there until the
  // new one is saved: it was taken off on this tap, so a pad closed without
  // signing lost the captain's (Dec 2026).
  const handleResign = useCallback(() => {
    setStrokes([]);
    currentStrokeRef.current = [];
    setHasUnsavedChanges(false);
    setIsLocked(false);
    setSelectedCrewId(likelySigner(flightCrew)?.id ?? "");
    setLicenseInput("");
  }, [flightCrew]);

  const handleCrewChange = useCallback((crewId: string) => {
    setSelectedCrewId(crewId);
    setLicenseInput("");
  }, []);

  const hasSignature = strokes.length > 0;
  const showLicenseInput = selectedCrew && !selectedCrew.licenseNumber;
  const canSign = selectedCrewId && !isLocked;

  // Locked state - show saved signature with signer details
  if (isLocked && initialSignature) {
    return (
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        {/* Signer Info Header */}
        <div className="px-4 py-3 bg-muted/50 border-b border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-primary" />
              <div>
                <p className="text-sm font-medium">
                  {initialSignature.signerName}
                  {initialSignature.signerRole && (
                    <span className="ml-1.5 text-xs text-muted-foreground font-normal">
                      ({initialSignature.signerRole.toUpperCase()})
                    </span>
                  )}
                </p>
                {initialSignature.signerLicenseNumber && (
                  <p className="text-xs text-muted-foreground">
                    Licence: {initialSignature.signerLicenseNumber}
                  </p>
                )}
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResign}
              disabled={disabled}
              className="h-9 text-xs"
            >
              <PenLine className="h-3.5 w-3.5 mr-1" />
              Re-sign
            </Button>
          </div>
        </div>

        {/* Signature Display */}
        <div ref={containerRef} className="relative bg-background">
          <canvas
            ref={canvasRef}
            width={canvasSize.width}
            height={canvasSize.height}
            className="w-full touch-none text-foreground"
          />
          {/* Signature line */}
          <div className="absolute bottom-6 left-4 right-4 border-b border-dashed border-muted-foreground/30" />
        </div>

        {/* Timestamp */}
        <div className="px-4 py-2 bg-muted/30 border-t border-border">
          <p className="text-[11px] text-muted-foreground text-center">
            Signed on{" "}
            {formatStamp(initialSignature.capturedAt)}
          </p>
        </div>
      </div>
    );
  }

  // No crew available
  if (flightCrew.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-muted/20 p-6">
        <div className="text-center text-muted-foreground">
          <UserCheck className="h-8 w-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm font-medium">No crew assigned</p>
          <p className="text-xs mt-1">
            Assign crew members to this flight to enable signature capture
          </p>
        </div>
      </div>
    );
  }

  // Editable state
  return (
    <div
      className={cn(
        "overflow-hidden",
        fill
          ? // Held sideways to sign, the natural way to: the signer stands
            // beside the pad, not over it, or a strip is left (Dec 2026).
              "flex h-full flex-col bg-background sideways:flex-row"
          : "rounded-lg border border-border bg-card"
      )}
    >
      {/* Crew Selection Header */}
      <div
        className={cn(
          "px-4 py-3 bg-muted/50 border-b border-border space-y-3",
          fill && "sideways:w-60 sideways:shrink-0 sideways:overflow-y-auto sideways:border-b-0 sideways:border-r",
        )}
      >
        <div className="space-y-1.5">
          <Label
            id={`${fieldId}-signer-label`}
            className="text-xs font-medium text-muted-foreground uppercase tracking-wide"
          >
            Signing Crew Member
          </Label>
          <ChoicePicker
            label="Signing Crew Member"
            value={selectedCrewId}
            options={flightCrew.map((crew) => ({ value: crew.id, label: crew.name, hint: crew.role.toUpperCase() }))}
            onValueChange={handleCrewChange}
            disabled={disabled}
            align="start"
            className="control-surface flex h-10 w-full items-center justify-between gap-2 rounded-full px-4 text-left text-sm outline-none focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
          >
            <span id={`${fieldId}-signer`} className={cn("min-w-0 truncate", !selectedCrew && "text-muted-foreground")}>
              {selectedCrew ? (
                <>
                  <span className="font-medium">{selectedCrew.name}</span>
                  <span className="ml-2 text-muted-foreground">({selectedCrew.role.toUpperCase()})</span>
                </>
              ) : (
                "Select who is signing…"
              )}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </ChoicePicker>
        </div>

        {/* License field - only show when crew is selected */}
        {selectedCrew && (
          <div className="space-y-1.5">
            <Label
              htmlFor={`${fieldId}-license`}
              className="text-xs font-medium text-muted-foreground uppercase tracking-wide"
            >
              Licence Number
            </Label>
            {showLicenseInput ? (
              <Input
                id={`${fieldId}-license`}
                type="text"
                placeholder="Enter licence number"
                value={licenseInput}
                onChange={(e) => setLicenseInput(e.target.value)}
                disabled={disabled}
                className="bg-background"
              />
            ) : (
              <div className="px-3 py-2 bg-background rounded-md border border-input text-sm">
                {selectedCrew.licenseNumber}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Signature Canvas - only show when crew is selected */}
      {canSign ? (
        <div className={cn(fill && "flex min-h-0 min-w-0 flex-1 flex-col")}>
          <div
            ref={containerRef}
            className={cn("relative bg-background", fill && "flex-1 min-h-0")}
          >
            <canvas
              ref={canvasRef}
              width={canvasSize.width}
              height={canvasSize.height}
              className="w-full touch-none text-foreground cursor-crosshair"
              onMouseDown={handleStart}
              onMouseMove={handleMove}
              onMouseUp={handleEnd}
              onMouseLeave={handleEnd}
              onTouchStart={handleStart}
              onTouchMove={handleMove}
              onTouchEnd={handleEnd}
            />
            {/* Signature line */}
            <div className="absolute bottom-6 left-4 right-4 border-b border-dashed border-muted-foreground/30" />
            {/* Placeholder text */}
            {!hasSignature && !isDrawing && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="text-muted-foreground text-sm">
                  Sign above the line
                </span>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className={cn("px-4 py-3 bg-muted/30 border-t border-border", fill && "pb-chrome")}>
            <div className="flex items-center justify-between gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={handleClear}
                disabled={disabled || !hasSignature}
                className="flex-1"
              >
                <Trash2 className="h-4 w-4 mr-1.5" />
                Clear
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={handleSave}
                disabled={disabled || !hasSignature || !hasUnsavedChanges}
                className="flex-1"
              >
                <Check className="h-4 w-4 mr-1.5" />
                Save Signature
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* Prompt to select crew */
        <div className="px-4 py-8 bg-background">
          <div className="text-center text-muted-foreground">
            <PenLine className="h-6 w-6 mx-auto mb-2 opacity-40" />
            <p className="text-sm">Select a crew member above to sign</p>
          </div>
        </div>
      )}
    </div>
  );
}
