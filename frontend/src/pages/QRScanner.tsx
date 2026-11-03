
import { useEffect, useRef, useState } from 'react';

import {
  Html5Qrcode,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode';

import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material';

// Asset information structure
type AssetStatus = 'Available' | 'In Use' | 'Maintenance';

type Asset = {
  id: string;
  name: string;
  category: string;
  location: string;
  status: AssetStatus;
};

function QRScanner() {
  // Load assets saved by the Asset Management page
  const [assets] = useState<Asset[]>(() => {
    try {
      const savedAssets = localStorage.getItem('infracore-assets');

      if (!savedAssets) return [];

      const parsed: unknown = JSON.parse(savedAssets);

      return Array.isArray(parsed) ? (parsed as Asset[]) : [];
    } catch (error) {
      console.error('Error loading assets:', error);
      return [];
    }
  });

  const [isScanning, setIsScanning] = useState(false);
  const [scannedValue, setScannedValue] = useState('');
  const [scannerError, setScannerError] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerRunningRef = useRef(false);
  const alreadyScannedRef = useRef(false);

  // Stop the camera scanner
  const stopScanner = async () => {
    const scanner = scannerRef.current;

    if (!scanner) {
      setIsScanning(false);
      return;
    }

    try {
      if (scannerRunningRef.current) {
        await scanner.stop();
        scannerRunningRef.current = false;
      }

      scanner.clear();
    } catch (error) {
      console.error('Error stopping scanner:', error);

      try {
        scanner.clear();
      } catch (clearError) {
        console.error('Error clearing scanner:', clearError);
      }
    } finally {
      scannerRef.current = null;
      scannerRunningRef.current = false;
      setIsScanning(false);
    }
  };

  // Start QR scanning
  const startScanner = async () => {
    if (scannerRef.current) return;

    setScannedValue('');
    setScannerError('');
    alreadyScannedRef.current = false;

    const scanner = new Html5Qrcode('asset-qr-reader', {
      verbose: false,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.QR_CODE,
      ],
    });

    scannerRef.current = scanner;
    scannerRunningRef.current = true;
    setIsScanning(true);

    try {
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
        },
        (decodedText: string) => {
          if (alreadyScannedRef.current) return;

          alreadyScannedRef.current = true;
          setScannedValue(decodedText.trim());

          void stopScanner();
        },
        () => {
          // Ignore messages when no QR code is detected.
        }
      );
    } catch (error: unknown) {
      console.error('Camera error:', error);

      try {
        scanner.clear();
      } catch (clearError: unknown) {
        console.error('Error clearing scanner:', clearError);
      }

      scannerRef.current = null;
      scannerRunningRef.current = false;
      setIsScanning(false);

      setScannerError(
        'Unable to access the camera. Please check your camera permissions and try again.'
      );
    }
  };

  // Stop camera when leaving the page
  useEffect(() => {
    return () => {
      const scanner = scannerRef.current;

      if (scanner && scannerRunningRef.current) {
        void scanner.stop()
          .then(() => scanner.clear())
          .catch((error: unknown) => {
            console.error('Scanner cleanup error:', error);
          });
      } else if (scanner) {
        try {
          scanner.clear();
        } catch (error: unknown) {
          console.error('Scanner cleanup error:', error);
        }
      }
    };
  }, []);

  // Find the asset matching the scanned ID
  const matchingAsset = assets.find(
    (asset) => asset.id === scannedValue
  );

  return (
    <Box>

      {/* Page Heading */}
      <Stack spacing={1} sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 'bold' }}>
          QR Scanner
        </Typography>

        <Typography color="text.secondary">
          Scan an asset QR code to view its information.
        </Typography>
      </Stack>

      {/* Scanner Section */}
      <Paper
        elevation={0}
        sx={{
          p: 3,
          border: '1px solid #E5E7EB',
          borderRadius: 3,
        }}
      >
        <Stack spacing={2} sx={{ alignItems: 'center' }}>

          <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
            Scan Asset QR Code
          </Typography>

          <Typography
            variant="body2"
            sx={{ color: 'text.secondary', textAlign: 'center' }}
          >
            Start the camera and position an asset QR code
            inside the scanning area.
          </Typography>

          <Stack direction="row" spacing={2}>
            <Button
              variant="contained"
              onClick={startScanner}
              disabled={isScanning}
            >
              Start Scanner
            </Button>

            <Button
              variant="outlined"
              onClick={() => void stopScanner()}
              disabled={!isScanning}
            >
              Stop Scanner
            </Button>
          </Stack>

          {/* Camera scanning area */}
          <Box
            id="asset-qr-reader"
            sx={{
              width: '100%',
              maxWidth: 500,
              mt: 2,
            }}
          />

          {isScanning && (
            <Alert severity="info">
              Camera is active. Position the QR code in front
              of the camera.
            </Alert>
          )}

          {scannerError && (
            <Alert severity="error">
              {scannerError}
            </Alert>
          )}

        </Stack>
      </Paper>

      {/* Scanned Asset Information */}
      {scannedValue && (
        <Paper
          elevation={0}
          sx={{
            mt: 3,
            p: 3,
            border: '1px solid #E5E7EB',
            borderRadius: 3,
          }}
        >

          {matchingAsset ? (
            <Stack spacing={2}>

              <Alert severity="success">
                Asset successfully identified!
              </Alert>

              <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
                Asset Information
              </Typography>

              <Typography>
                <strong>Asset ID:</strong> {matchingAsset.id}
              </Typography>

              <Typography>
                <strong>Asset Name:</strong> {matchingAsset.name}
              </Typography>

              <Typography>
                <strong>Category:</strong> {matchingAsset.category}
              </Typography>

              <Typography>
                <strong>Location:</strong> {matchingAsset.location}
              </Typography>

              <Stack direction="row" sx={{ spacing: 1, alignItems: 'center' }}>
                <strong>Status:</strong>

                <Chip
                  size="small"
                  label={matchingAsset.status}
                  color={
                    matchingAsset.status === 'Available'
                      ? 'success'
                      : matchingAsset.status === 'In Use'
                        ? 'info'
                        : 'warning'
                  }
                />
              </Stack>

              <Button
                variant="outlined"
                onClick={() => setScannedValue('')}
              >
                Scan Another Asset
              </Button>

            </Stack>
          ) : (
            <Alert severity="warning">
              QR code detected, but no matching asset was found.

              <br />

              Scanned value: {scannedValue}
            </Alert>
          )}

        </Paper>
      )}

    </Box>
  );
}

export default QRScanner;
