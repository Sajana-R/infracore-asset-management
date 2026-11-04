
import { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';


import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  InputAdornment,
} from '@mui/material';

import {
  AddOutlined,
  EditOutlined,
  DeleteOutlineOutlined,
  SearchOutlined,
} from '@mui/icons-material';

// Asset status types
type AssetStatus = 'Available' | 'In Use' | 'Maintenance';

// Asset information structure
type Asset = {
  id: string;
  name: string;
  category: string;
  location: string;
  status: AssetStatus;
};

const generateNextAssetId = (assets: Asset[]): string => {
  const existingNumbers = assets
    .map((asset) => {
      const match = asset.id.match(/^AST-(\d+)$/);

      // Ignore old timestamp-based IDs
      if (!match || match[1].length > 6) {
        return 0;
      }

      return Number(match[1]);
    });

  const nextNumber = Math.max(0, ...existingNumbers) + 1;

  return `AST-${String(nextNumber).padStart(3, '0')}`;
}; 

// Initial sample asset information
const initialAssets: Asset[] = [
  {
    id: 'AST-001',
    name: 'Dell Laptop',
    category: 'IT Equipment',
    location: 'IT Department',
    status: 'Available',
  },

  {
    id: 'AST-002',
    name: 'Epson Projector',
    category: 'Electronics',
    location: 'Lecture Hall 01',
    status: 'In Use',
  },
  {
    id: 'AST-003',
    name: 'Office Printer',
    category: 'Office Equipment',
    location: 'Admin Office',
    status: 'Maintenance',
  },
  {
    id: 'AST-004',
    name: 'HP Desktop',
    category: 'IT Equipment',
    location: 'Computer Lab',
    status: 'Available',
  },
  {
    id: 'AST-005',
    name: 'Conference Table',
    category: 'Furniture',
    location: 'Meeting Room',
    status: 'In Use',
  },
]; 

// Empty form
const emptyForm = {
  name: '',
  category: '',
  location: '',
  status: 'Available' as AssetStatus,
};

function Assets() {

  // Store asset records
  const [assets, setAssets] = useState<Asset[]>(() => {
  try {
    const savedAssets = localStorage.getItem('infracore-assets');

    return savedAssets
      ? (JSON.parse(savedAssets) as Asset[])
      : initialAssets;
  } catch (error) {
    console.error('Error loading saved assets:', error);
    return initialAssets;
  }
});

useEffect(() => {
    localStorage.setItem('infracore-assets', JSON.stringify(assets));
  }, [assets]);

  const [selectedAssetForQR, setSelectedAssetForQR] =useState<Asset | null>(null);

  // Search and filter
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // Dialog and form states
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  // Filter asset records
  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {

      const searchMatch =
        `${asset.id} ${asset.name} ${asset.category} ${asset.location} ${asset.status}`
          .toLowerCase()
          .includes(search.toLowerCase());

      const statusMatch =
        statusFilter === 'All' || asset.status === statusFilter;

      return searchMatch && statusMatch;
    });
  }, [assets, search, statusFilter]);

  // Open add asset form
  const handleAdd = () => {
    setEditingId(null);
    setForm(emptyForm);
    setOpen(true);
  };

  // Open edit asset form
  const handleEdit = (asset: Asset) => {
    setEditingId(asset.id);

    setForm({
      name: asset.name,
      category: asset.category,
      location: asset.location,
      status: asset.status,
    });

    setOpen(true);
  };

  // Save new or edited asset
  const handleSave = () => {

    if (
      !form.name.trim() ||
      !form.category.trim() ||
      !form.location.trim()
    ) {
      return;
    }

    if (editingId) {

      // Update existing asset
      setAssets((currentAssets) =>
        currentAssets.map((asset) =>
          asset.id === editingId
            ? { ...asset, ...form }
            : asset
        )
      );

    } else {

      // Add new asset
      const newAsset: Asset = {
        id: generateNextAssetId(assets),
        ...form,
      };

      setAssets((currentAssets) => [
        ...currentAssets,
        newAsset,
      ]);
    }

    setOpen(false);
  };

  // Delete asset
  const handleDelete = (id: string) => {

    const confirmed = window.confirm(
      'Are you sure you want to delete this asset?'
    );

    if (confirmed) {
      setAssets((currentAssets) =>
        currentAssets.filter((asset) => asset.id !== id)
      );
    }
  };

  // Download QR Code
const handleDownloadQR = () => {
  if (!selectedAssetForQR) return;

  const svg = document.getElementById('asset-qr-svg');

  if (!(svg instanceof SVGSVGElement)) return;

  const svgData = new XMLSerializer().serializeToString(svg);

  const blob = new Blob([svgData], {
    type: 'image/svg+xml;charset=utf-8',
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');

  link.href = url;
  link.download = `${selectedAssetForQR.id}-QR.svg`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Print QR Code Label
const handlePrintQR = () => {
  if (!selectedAssetForQR) return;

  const svg = document.getElementById('asset-qr-svg');

  if (!(svg instanceof SVGSVGElement)) return;

  const printWindow = window.open(
    '',
    '_blank',
    'width=600,height=700'
  );

  if (!printWindow) {
    window.alert('Please allow pop-ups to print the QR label.');
    return;
  }

  const doc = printWindow.document;

  doc.title = `${selectedAssetForQR.id} QR Label`;

  const style = doc.createElement('style');

  style.textContent = `
    body {
      font-family: Arial, sans-serif;
      text-align: center;
      padding: 30px;
    }

    .label {
      border: 2px solid #333;
      border-radius: 10px;
      padding: 25px;
      display: inline-block;
    }

    svg {
      width: 220px;
      height: 220px;
    }

    h2 {
      margin-bottom: 8px;
    }
  `;

  const container = doc.createElement('div');
  container.className = 'label';

  const heading = doc.createElement('h2');
  heading.textContent = selectedAssetForQR.name;

  const idText = doc.createElement('p');
  idText.textContent = `Asset ID: ${selectedAssetForQR.id}`;

  const qrImage = svg.cloneNode(true) as SVGSVGElement;

  container.appendChild(heading);
  container.appendChild(qrImage);
  container.appendChild(idText);

  doc.head.appendChild(style);
  doc.body.replaceChildren(container);

  printWindow.onafterprint = () => printWindow.close();

  printWindow.focus();
  printWindow.print();
};

  return (
    <Box>

      {/* PAGE HEADING */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{
          mb: 3,
          justifyContent: 'space-between',
          alignItems: { xs: 'stretch', sm: 'center' },
        }}
      >

        <Box>
          <Typography variant="h5" sx={{fontWeight: 'bold'}}>
            Asset Catalog
          </Typography>

          <Typography color="text.secondary">
            Manage all your registered assets.
          </Typography>
        </Box>

        <Button
          variant="contained"
          startIcon={<AddOutlined />}
          onClick={handleAdd}
        >
          Add New Asset
        </Button>

      </Stack>

      {/* SEARCH AND FILTER */}
      <Paper
        elevation={0}
        sx={{
          p: 2,
          border: '1px solid #E5E7EB',
          borderRadius: 3,
          mb: 3,
        }}
      >

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
        >

          <TextField
            fullWidth
            size="small"
            placeholder="Search by ID, name, category or location..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlined />
                  </InputAdornment>
                ),
              },
            }}
          />

          <TextField
            select
            size="small"
            label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            sx={{ minWidth: { sm: 190 } }}
          >
            <MenuItem value="All">All Statuses</MenuItem>
            <MenuItem value="Available">Available</MenuItem>
            <MenuItem value="In Use">In Use</MenuItem>
            <MenuItem value="Maintenance">Maintenance</MenuItem>
          </TextField>

        </Stack>

      </Paper>

      {/* ASSET TABLE */}
      <Paper
        elevation={0}
        sx={{
          border: '1px solid #E5E7EB',
          borderRadius: 3,
          overflow: 'hidden',
        }}
      >

        <Box sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
            Registered Assets
          </Typography>

          <Typography variant="body2" color="text.secondary">
            Showing {filteredAssets.length} of {assets.length} assets
          </Typography>
        </Box>

        <TableContainer sx={{ overflowX: 'auto' }}>
          <Table sx={{ minWidth: 750 }}>

            <TableHead>
              <TableRow sx={{ backgroundColor: '#F5F7FB' }}>
                <TableCell><b>Asset ID</b></TableCell>
                <TableCell><b>Asset Name</b></TableCell>
                <TableCell><b>Category</b></TableCell>
                <TableCell><b>Location</b></TableCell>
                <TableCell><b>Status</b></TableCell>
                <TableCell align="center"><b>Actions</b></TableCell>
              </TableRow>
            </TableHead>

            <TableBody>

              {filteredAssets.length > 0 ? (

                filteredAssets.map((asset) => (

                  <TableRow key={asset.id} hover>

                    <TableCell>{asset.id}</TableCell>

                    <TableCell>
                      <Typography sx={{ fontWeight: 600 }}>
                        {asset.name}
                      </Typography>
                    </TableCell>

                    <TableCell>{asset.category}</TableCell>

                    <TableCell>{asset.location}</TableCell>

                    <TableCell>
                      <Chip
                        size="small"
                        label={asset.status}
                        color={
                          asset.status === 'Available'
                            ? 'success'
                            : asset.status === 'In Use'
                              ? 'info'
                              : 'warning'
                        }
                      />
                    </TableCell>

                    <TableCell align="center">

                        {/* Edit Button */}
                        <IconButton
                            color="primary"
                            onClick={() => handleEdit(asset)}
                            aria-label="Edit asset"
                        >
                            <EditOutlined />
                        </IconButton>

                        {/* Delete Button */}
                        <IconButton
                            color="error"
                            onClick={() => handleDelete(asset.id)}
                            aria-label="Delete asset"
                        >
                            <DeleteOutlineOutlined />
                        </IconButton>

                        {/* QR Code Button */}
                        <Button
                            size="small"
                            variant="outlined"
                            onClick={() => setSelectedAssetForQR(asset)}
                        >
                            QR Code
                        </Button>

                    </TableCell>

                  </TableRow>

                ))

              ) : (

                <TableRow>
                  <TableCell colSpan={6} align="center">
                    <Typography color="text.secondary" sx={{ py: 3 }}>
                      No matching assets found.
                    </Typography>
                  </TableCell>
                </TableRow>

              )}

            </TableBody>
          </Table>
        </TableContainer>

      </Paper>

      {/* ADD / EDIT DIALOG */}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth="sm"
      >

        <DialogTitle>
          {editingId ? 'Edit Asset' : 'Add New Asset'}
        </DialogTitle>

        <DialogContent>

          <Stack spacing={2} sx={{ mt: 1 }}>

            <TextField
              label="Asset Name"
              fullWidth
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
            />

            <TextField
              label="Category"
              fullWidth
              placeholder="Example: IT Equipment"
              value={form.category}
              onChange={(event) =>
                setForm({ ...form, category: event.target.value })
              }
            />

            <TextField
              label="Location"
              fullWidth
              placeholder="Example: Computer Lab"
              value={form.location}
              onChange={(event) =>
                setForm({ ...form, location: event.target.value })
              }
            />

            <TextField
              select
              label="Status"
              fullWidth
              value={form.status}
              onChange={(event) =>
                setForm({
                  ...form,
                  status: event.target.value as AssetStatus,
                })
              }
            >
              <MenuItem value="Available">Available</MenuItem>
              <MenuItem value="In Use">In Use</MenuItem>
              <MenuItem value="Maintenance">Maintenance</MenuItem>
            </TextField>

          </Stack>

        </DialogContent>

        <DialogActions sx={{ p: 2 }}>

          <Button onClick={() => setOpen(false)}>
            Cancel
          </Button>

          <Button
            variant="contained"
            onClick={handleSave}
            disabled={
              !form.name.trim() ||
              !form.category.trim() ||
              !form.location.trim()
            }
          >
            {editingId ? 'Save Changes' : 'Add Asset'}
          </Button>

        </DialogActions>

      </Dialog>

      <Dialog
  open={Boolean(selectedAssetForQR)}
  onClose={() => setSelectedAssetForQR(null)}
>
  <DialogTitle>Asset QR Code</DialogTitle>

  <DialogContent
    sx={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 2,
      p: 3,
    }}
  >
    {selectedAssetForQR && (
      <>
        <QRCodeSVG
            id="asset-qr-svg"
            value={selectedAssetForQR.id}
            size={220}
            level="H"
            includeMargin
        />

        <Typography variant="h6">
          {selectedAssetForQR.name}
        </Typography>

        <Typography variant="body2">
          Asset ID: {selectedAssetForQR.id}
        </Typography>
      </>
    )}
  </DialogContent>

  <DialogActions sx={{ p: 2 }}>

    <Button
        variant="outlined"
        onClick={handleDownloadQR}
    >
        Download QR
    </Button>

    <Button
        variant="contained"
        onClick={handlePrintQR}
    >
        Print Label
    </Button>

    <Button
        onClick={() => setSelectedAssetForQR(null)}
    >
        Close
    </Button>

  </DialogActions>
</Dialog>

    </Box>

    
  );
}

export default Assets;
