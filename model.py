import os
from groq import Groq
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Initialize Groq client
client = Groq(
    api_key=os.getenv("GROQ_API_KEY")
)

# Send request
response = client.chat.completions.create(
    model="openai/gpt-oss-20b",
    messages=[
        {
            "role": "system",
            "content": "You are a helpful Science Assistant. Do not answer any queries other than science."
        },
        {
            "role": "user",
            "content": "Explain what is spaceX."
        }
    ],
max_tokens=200,
temperature =0.7,
top_p=0.9,
seed =42,
stop =None
)

# Print response
print(response.choices[0].message.content)