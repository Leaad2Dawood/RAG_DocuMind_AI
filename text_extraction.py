import fitz
import os

# PDF directory
PDF_FOLDER = "files"

# Output directory
OUTPUT_FOLDER = "extracted_text"

os.makedirs(OUTPUT_FOLDER, exist_ok=True)

# Get all PDF files
pdf_files = [
    file for file in os.listdir(PDF_FOLDER)
    if file.lower().endswith(".pdf")
]

# Extract text one PDF at a time
for pdf_file in sorted(pdf_files):

    pdf_path = os.path.join(PDF_FOLDER, pdf_file)

    print("\n" + "=" * 70)
    print(f"Processing: {pdf_file}")
    print("=" * 70)

    # Open PDF
    doc = fitz.open(pdf_path)

    extracted_text = ""

    # Extract text page by page
    for page_number, page in enumerate(doc, start=1):

        text = page.get_text()

        extracted_text += f"\n--- Page {page_number} ---\n"
        extracted_text += text

    doc.close()

    # Print extracted text
    print(extracted_text)

    # Save as TXT
    output_name = os.path.splitext(pdf_file)[0] + ".txt"
    output_path = os.path.join(OUTPUT_FOLDER, output_name)

    with open(output_path, "w", encoding="utf-8") as file:
        file.write(extracted_text)

    print(f"\nSaved: {output_path}")

print("\nAll PDFs processed successfully!")